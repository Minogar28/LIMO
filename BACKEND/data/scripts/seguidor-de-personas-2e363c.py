#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
seguidor_personas_limo.py (Version mejorada con visor en vivo y autodeteccion)

Guia 7 - Proyecto Final de Robotica (Grupo 3): Robot seguidor de personas.
Universidad de Cartagena - Programa de Ingenieria de Sistemas.
Plataforma: LIMO Pro, ROS Noetic, Python 3, OpenCV.
"""

import csv
import math
import os
import threading
import time

import cv2
import numpy as np
import rospy
from geometry_msgs.msg import Twist
from sensor_msgs.msg import Image, LaserScan
from std_msgs.msg import Bool, String

# Estados de la maquina de control
DETENIDO = "DETENIDO"   # sin objetivo, sin datos validos o parada activa
SEGUIR = "SEGUIR"       # objetivo visible: centrar y mantener distancia
PERDIDO = "PERDIDO"     # objetivo no visto recientemente: el robot espera quieto


def limitar(valor, minimo, maximo):
    """Restringe un valor al intervalo [minimo, maximo]."""
    return max(minimo, min(maximo, valor))


def imagen_a_bgr(msg):
    """Convierte un sensor_msgs/Image a una matriz BGR de OpenCV sin cv_bridge."""
    enc = msg.encoding.lower()
    buf = np.frombuffer(msg.data, dtype=np.uint8)
    try:
        if enc in ("bgr8", "rgb8"):
            img = buf.reshape(msg.height, msg.step)[:, :msg.width * 3]
            img = img.reshape(msg.height, msg.width, 3)
            if enc == "rgb8":
                img = cv2.cvtColor(img, cv2.COLOR_RGB2BGR)
            return np.ascontiguousarray(img)
        if enc in ("bgra8", "rgba8"):
            img = buf.reshape(msg.height, msg.step)[:, :msg.width * 4]
            img = img.reshape(msg.height, msg.width, 4)
            codigo = cv2.COLOR_BGRA2BGR if enc == "bgra8" else cv2.COLOR_RGBA2BGR
            return np.ascontiguousarray(cv2.cvtColor(img, codigo))
        if enc in ("mono8", "8uc1"):
            img = buf.reshape(msg.height, msg.step)[:, :msg.width]
            return cv2.cvtColor(np.ascontiguousarray(img), cv2.COLOR_GRAY2BGR)
    except ValueError:
        return None
    return None


def detectar_personas(hog, frame_bgr, ancho_proc, peso_min):
    """Detecta personas de cuerpo completo con HOG + SVM."""
    alto, ancho = frame_bgr.shape[:2]
    escala = float(ancho_proc) / ancho if ancho > ancho_proc else 1.0
    if escala != 1.0:
        pequena = cv2.resize(frame_bgr, (int(ancho * escala), int(alto * escala)))
    else:
        pequena = frame_bgr

    rects, pesos = hog.detectMultiScale(
        pequena, winStride=(8, 8), padding=(8, 8), scale=1.05)
    if len(rects) == 0:
        return []

    pesos = np.array(pesos).flatten()
    resultado = []
    for (x, y, w, h), peso in zip(rects, pesos):
        if peso >= peso_min:
            resultado.append((x / escala, y / escala, w / escala, h / escala,
                              float(peso)))
    return resultado


def rumbo_desde_pixel(cx_norm, hfov_rad):
    """Rumbo (rad) de la persona respecto al frente del robot (+ = izquierda)."""
    return -(cx_norm - 0.5) * hfov_rad


def valores_sector(ang, rng, valido, centro, semiancho):
    """Lecturas validas del LiDAR dentro de [centro - semiancho, centro + semiancho]."""
    dif = np.arctan2(np.sin(ang - centro), np.cos(ang - centro))
    mascara = valido & (np.abs(dif) <= semiancho)
    return rng[mascara]


def calcular_orden(rumbo, dist, frente_min, p):
    """Calcula (v, w, motivo) a partir del rumbo y la distancia a la persona."""
    w = 0.0
    if abs(rumbo) > p["banda_angular"]:
        w = limitar(p["k_w"] * rumbo, -p["w_max"], p["w_max"])

    if dist is None or frente_min is None:
        return 0.0, w, "sin_lectura_lidar"

    if dist < p["d_parada"] or frente_min < p["d_parada"]:
        return 0.0, w, "distancia_minima"

    error = dist - p["d_objetivo"]
    if error <= p["banda_distancia"]:
        return 0.0, w, "distancia_ok"

    v = limitar(p["k_v"] * error, 0.0, p["v_max"])
    factor = max(0.0, 1.0 - abs(rumbo) / p["ang_alineacion"])
    return v * factor, w, "avanzando"


def buscar_topico_imagen():
    """Busca automaticamente el topico de camara RGB/Color activo en ROS."""
    topicos = rospy.get_published_topics()
    candidatos = [
        t for t, tipo in topicos
        if tipo == "sensor_msgs/Image"
        and ("color" in t or "rgb" in t)
        and "debug" not in t
        and "depth" not in t
    ]
    for preferido in ("/camera/color/image_raw", "/camera/rgb/image_raw"):
        if preferido in candidatos:
            return preferido
    if candidatos:
        return candidatos[0]
    todos = [t for t, tipo in topicos if tipo == "sensor_msgs/Image" and "debug" not in t]
    return todos[0] if todos else "/camera/color/image_raw"


class SeguidorPersonas(object):

    def __init__(self):
        gp = rospy.get_param

        # Topicos (si ~topic_imagen es 'auto', lo detecta solo)
        param_img = gp("~topic_imagen", "auto")
        self.topic_imagen = buscar_topico_imagen() if param_img == "auto" else param_img
        self.topic_scan = gp("~topic_scan", "/scan")
        self.topic_cmd = gp("~topic_cmd", "/cmd_vel")

        # Parametros de control
        self.p = {
            "v_max": gp("~v_max", 0.15),
            "w_max": gp("~w_max", 0.35),
            "k_w": gp("~k_w", 1.0),
            "k_v": gp("~k_v", 0.4),
            "d_objetivo": gp("~d_objetivo", 1.50),
            "d_parada": gp("~d_parada", 0.80),
            "banda_distancia": gp("~banda_distancia", 0.10),
            "banda_angular": math.radians(gp("~banda_angular_deg", 3.0)),
            "ang_alineacion": math.radians(gp("~ang_alineacion_deg", 35.0)),
        }

        # Percepcion
        self.hfov = math.radians(gp("~hfov_deg", 60.0))
        self.ancho_proc = gp("~ancho_proc", 320)
        self.peso_min = gp("~peso_min", 0.5)
        self.fps_max = gp("~fps_max", 6.0)
        self.frames_confirmacion = gp("~frames_confirmacion", 3)
        self.umbral_asociacion = gp("~umbral_asociacion", 0.25)
        self.semiancho_persona = math.radians(gp("~semiancho_persona_deg", 6.0))
        self.semiancho_frente = math.radians(gp("~semiancho_frente_deg", 15.0))
        self.offset_lidar = gp("~offset_lidar_rad", 0.0)

        # Tiempos y visualizacion
        self.timeout_scan = gp("~timeout_scan", 0.5)
        self.tolerancia_deteccion = gp("~tolerancia_deteccion", 0.5)
        self.timeout_perdida = gp("~timeout_perdida", 2.0)
        self.publicar_debug = gp("~publicar_debug", True)
        self.mostrar_ventana = gp("~mostrar_ventana", True)

        # Registro CSV opcional
        ruta_csv = gp("~ruta_csv", "")
        self.csv_file = None
        self.csv_writer = None
        if ruta_csv:
            ruta_csv = os.path.expanduser(ruta_csv)
            self.csv_file = open(ruta_csv, "w", newline="")
            self.csv_writer = csv.writer(self.csv_file)
            self.csv_writer.writerow(
                ["t", "estado", "rumbo_deg", "dist_m", "frente_min_m",
                 "v", "w", "n_detecciones", "motivo"])

        # Detector HOG de personas
        self.hog = cv2.HOGDescriptor()
        self.hog.setSVMDetector(cv2.HOGDescriptor_getDefaultPeopleDetector())

        # Estado compartido
        self.lock = threading.Lock()
        self.objetivo = None
        self.candidato = None
        self.n_detecciones = 0
        self.scan = None
        self.parada = False
        self.t_ultima_proc = 0.0
        self.t_ultimo_cuadro = None
        self.estado = DETENIDO
        self.ultimo_rumbo = None
        self.ultima_dist = None
        self.ultimo_v = 0.0
        self.ultimo_w = 0.0
        self.vista_debug = None

        # Comunicaciones ROS
        self.pub_cmd = rospy.Publisher(self.topic_cmd, Twist, queue_size=1)
        self.pub_estado = rospy.Publisher("/seguimiento/estado", String, queue_size=1)
        self.pub_debug = rospy.Publisher("/seguimiento/debug_image", Image, queue_size=1)
        rospy.Subscriber(self.topic_imagen, Image, self.cb_imagen,
                         queue_size=1, buff_size=2 ** 24)
        rospy.Subscriber(self.topic_scan, LaserScan, self.cb_scan, queue_size=1)
        rospy.Subscriber("/seguimiento/parada", Bool, self.cb_parada, queue_size=1)

        rospy.on_shutdown(self.al_cerrar)
        self.timer = rospy.Timer(rospy.Duration(0.1), self.bucle_control)
        self.t_inicio = rospy.get_time()

        rospy.loginfo("====================================================")
        rospy.loginfo("Seguidor de Personas LIMO Pro INICIADO")
        rospy.loginfo("  Topico Camara : %s", self.topic_imagen)
        rospy.loginfo("  Topico LiDAR  : %s (offset=%.2f rad)", self.topic_scan, self.offset_lidar)
        rospy.loginfo("  Limites vel   : v_max=%.2f m/s | w_max=%.2f rad/s",
                      self.p["v_max"], self.p["w_max"])
        rospy.loginfo("  Controles     : [ESPACIO]=Parada | [Q/ESC]=Salir")
        rospy.loginfo("====================================================")

    def cb_parada(self, msg):
        with self.lock:
            self.parada = bool(msg.data)
        rospy.logwarn("Parada %s", "ACTIVADA" if msg.data else "liberada")

    def toggle_parada(self):
        with self.lock:
            self.parada = not self.parada
            estado_p = self.parada
        rospy.logwarn("Parada manual por teclado: %s", "ACTIVADA" if estado_p else "LIBERADA")

    def cb_scan(self, msg):
        n = len(msg.ranges)
        if n == 0:
            return
        ang = msg.angle_min + msg.angle_increment * np.arange(n) + self.offset_lidar
        rng = np.array(msg.ranges, dtype=float)
        r_max = msg.range_max if msg.range_max > 0 else float("inf")
        valido = np.isfinite(rng) & (rng > 0.0) & (rng >= msg.range_min) & (rng <= r_max)
        with self.lock:
            self.scan = {"ang": ang, "rng": rng, "valido": valido,
                         "t": rospy.get_time()}

    def cb_imagen(self, msg):
        ahora = rospy.get_time()
        self.t_ultimo_cuadro = ahora
        if self.fps_max > 0 and (ahora - self.t_ultima_proc) < 1.0 / self.fps_max:
            return
        frame = imagen_a_bgr(msg)
        if frame is None:
            rospy.logwarn_throttle(5.0, "Codificacion de imagen no soportada: %s",
                                   msg.encoding)
            return
        self.t_ultima_proc = ahora

        detecciones = detectar_personas(self.hog, frame, self.ancho_proc, self.peso_min)
        with self.lock:
            self.n_detecciones = len(detecciones)
            self.actualizar_objetivo(detecciones, frame.shape[1], ahora)
            objetivo = dict(self.objetivo) if self.objetivo else None
            estado = self.estado
            rumbo = self.ultimo_rumbo
            dist = self.ultima_dist
            v = self.ultimo_v
            w = self.ultimo_w

        vista = self.construir_vista_debug(frame, detecciones, objetivo, estado, rumbo, dist, v, w)
        with self.lock:
            self.vista_debug = vista

        if self.publicar_debug and self.pub_debug.get_num_connections() > 0:
            out = Image()
            out.header = msg.header
            out.height, out.width = vista.shape[:2]
            out.encoding = "bgr8"
            out.step = out.width * 3
            out.data = vista.tobytes()
            self.pub_debug.publish(out)

    def actualizar_objetivo(self, detecciones, ancho, t):
        cands = [(x, y, w, h, (x + w / 2.0) / ancho) for (x, y, w, h, _) in detecciones]

        if self.objetivo is not None:
            mejor = None
            for (x, y, w, h, cx) in cands:
                d = abs(cx - self.objetivo["cx"])
                if d <= self.umbral_asociacion and (mejor is None or d < mejor[0]):
                    mejor = (d, (x, y, w, h), cx)
            if mejor is not None:
                self.objetivo.update({"cx": mejor[2], "rect": mejor[1], "t_visto": t})
            return

        if not cands:
            self.candidato = None
            return
        x, y, w, h, cx = max(cands, key=lambda c: c[2] * c[3])
        if self.candidato and abs(cx - self.candidato["cx"]) <= self.umbral_asociacion:
            self.candidato["n"] += 1
            self.candidato["cx"] = cx
        else:
            self.candidato = {"cx": cx, "n": 1}
        if self.candidato["n"] >= self.frames_confirmacion:
            self.objetivo = {"cx": cx, "rect": (x, y, w, h), "t_visto": t}
            self.candidato = None
            rospy.loginfo(">>> OBJETIVO FIJADO <<<")

    def bucle_control(self, _evt):
        ahora = rospy.get_time()
        v, w, motivo = 0.0, 0.0, ""
        rumbo = dist = frente = None

        with self.lock:
            scan = self.scan
            parada = self.parada
            n_det = self.n_detecciones

            if parada:
                estado, motivo = DETENIDO, "parada_manual"
            elif scan is None or (ahora - scan["t"]) > self.timeout_scan:
                estado, motivo = DETENIDO, "lidar_invalido_o_antiguo"
            elif self.objetivo is None:
                estado, motivo = DETENIDO, "sin_objetivo"
            else:
                sin_ver = ahora - self.objetivo["t_visto"]
                if sin_ver <= self.tolerancia_deteccion:
                    estado = SEGUIR
                elif sin_ver <= self.timeout_perdida:
                    estado, motivo = PERDIDO, "objetivo_no_visible"
                else:
                    self.objetivo = None
                    estado, motivo = DETENIDO, "objetivo_liberado"
                    rospy.logwarn("Objetivo perdido: robot detenido")

            if estado == SEGUIR:
                rumbo = rumbo_desde_pixel(self.objetivo["cx"], self.hfov)
                vals = valores_sector(scan["ang"], scan["rng"], scan["valido"],
                                      rumbo, self.semiancho_persona)
                dist = float(np.percentile(vals, 25)) if vals.size else None
                vf = valores_sector(scan["ang"], scan["rng"], scan["valido"],
                                    0.0, self.semiancho_frente)
                frente = float(vf.min()) if vf.size else None

        if estado == SEGUIR:
            v, w, motivo = calcular_orden(rumbo, dist, frente, self.p)

        v = limitar(v, 0.0, self.p["v_max"])
        w = limitar(w, -self.p["w_max"], self.p["w_max"])

        with self.lock:
            self.estado = estado
            self.ultimo_rumbo = rumbo
            self.ultima_dist = dist
            self.ultimo_v = v
            self.ultimo_w = w

        cmd = Twist()
        cmd.linear.x = v
        cmd.angular.z = w
        self.pub_cmd.publish(cmd)
        self.pub_estado.publish(String(data=estado))

        if self.t_ultimo_cuadro is None and (ahora - self.t_inicio) > 4.0:
            rospy.logwarn_throttle(4.0, "Esperando imagenes en %s ...", self.topic_imagen)

        rospy.loginfo_throttle(
            1.0, "%s | rumbo=%s | dist=%s | F=%s | v=%.2f w=%.2f | %s",
            estado,
            "-" if rumbo is None else "%.1f deg" % math.degrees(rumbo),
            "-" if dist is None else "%.2f m" % dist,
            "-" if frente is None else "%.2f m" % frente,
            v, w, motivo)

        if self.csv_writer is not None:
            self.csv_writer.writerow([
                "%.3f" % ahora, estado,
                "" if rumbo is None else "%.2f" % math.degrees(rumbo),
                "" if dist is None else "%.3f" % dist,
                "" if frente is None else "%.3f" % frente,
                "%.3f" % v, "%.3f" % w, n_det, motivo])
            self.csv_file.flush()

    def construir_vista_debug(self, frame, detecciones, objetivo, estado, rumbo, dist, v, w):
        vista = frame.copy()
        h_img, w_img = vista.shape[:2]

        # Linea guia central
        cv2.line(vista, (w_img // 2, 0), (w_img // 2, h_img), (255, 255, 0), 1)

        for (x, y, bw, bh, peso) in detecciones:
            cv2.rectangle(vista, (int(x), int(y)), (int(x + bw), int(y + bh)),
                          (0, 255, 0), 2)
            cv2.putText(vista, f"Persona ({peso:.2f})", (int(x), max(15, int(y) - 5)),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 255, 0), 1)

        if objetivo is not None:
            x, y, bw, bh = objetivo["rect"]
            cv2.rectangle(vista, (int(x), int(y)), (int(x + bw), int(y + bh)),
                          (0, 0, 255), 3)
            cv2.putText(vista, "OBJETIVO", (int(x), max(20, int(y) - 8)),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 0, 255), 2)

        # Panel superior con telemetria
        color_estado = (0, 200, 0) if estado == SEGUIR else ((0, 165, 255) if estado == PERDIDO else (0, 0, 255))
        cv2.rectangle(vista, (0, 0), (w_img, 55), (20, 20, 20), -1)
        txt_d = "-" if dist is None else f"{dist:.2f}m"
        txt_r = "-" if rumbo is None else f"{math.degrees(rumbo):.1f}deg"
        cv2.putText(vista, f"ESTADO: {estado} | Dist: {txt_d} | Rumbo: {txt_r}",
                    (10, 22), cv2.FONT_HERSHEY_SIMPLEX, 0.55, color_estado, 2)
        cv2.putText(vista, f"Vel: v={v:.2f} m/s, w={w:.2f} rad/s | [ESPACIO]=Parada [Q]=Salir",
                    (10, 44), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (230, 230, 230), 1)
        return vista

    def al_cerrar(self):
        try:
            self.timer.shutdown()
        except Exception:
            pass
        for _ in range(5):
            self.pub_cmd.publish(Twist())
            time.sleep(0.05)
        if self.csv_file is not None:
            self.csv_file.close()
        try:
            cv2.destroyAllWindows()
        except Exception:
            pass


if __name__ == "__main__":
    rospy.init_node("seguidor_personas_limo")
    nodo = SeguidorPersonas()
    rate = rospy.Rate(15)

    while not rospy.is_shutdown():
        if nodo.mostrar_ventana:
            with nodo.lock:
                frame_mostrar = nodo.vista_debug.copy() if nodo.vista_debug is not None else None
            if frame_mostrar is not None:
                try:
                    cv2.imshow("LIMO Pro - Seguidor de Personas", frame_mostrar)
                    tecla = cv2.waitKey(1) & 0xFF
                    if tecla in (ord("q"), 27):
                        rospy.signal_shutdown("Cerrado por usuario desde ventana")
                        break
                    elif tecla == ord(" "):
                        nodo.toggle_parada()
                except cv2.error:
                    rospy.logwarn("Sin entorno grafico X11: desactivando ventana local.")
                    nodo.mostrar_ventana = False
        rate.sleep()
