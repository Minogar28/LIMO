#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
navegacion_aruco_limo.py

Navegacion mediante marcadores ArUco: el LIMO reconoce marcadores con la camara
y se desplaza entre puntos de referencia en el orden indicado por ~secuencia.

Plataforma: AgileX LIMO Pro, ROS Noetic, Python 3, OpenCV (cv2.aruco).

Cadena: percepcion (camara + LiDAR) -> procesamiento (deteccion ArUco + pose con
solvePnP) -> decision (maquina de estados) -> control (Twist en /cmd_vel).

Etapas de validacion (igual que en el seguidor de personas):
  A -> prueba en seco: detecta y decide, pero publica v=0 y w=0.
  B -> solo giro: busca y centra marcadores, sin avanzar (v=0).
  C -> navegacion completa con freno de seguridad por LiDAR.

Ejemplo:
  python3 navegacion_aruco_limo.py _etapa:=C _secuencia:=0,1,2 _tam_marcador:=0.10

El panel muestra en vivo las lineas "@telemetria {json}" y la imagen anotada se
publica en /aruco/debug_image (seleccionala en "Sensores en vivo").
"""

import json
import math
import threading
import time

import cv2
import numpy as np
import rospy
from geometry_msgs.msg import Twist
from sensor_msgs.msg import CameraInfo, Image, LaserScan
from std_msgs.msg import Bool, String

BUSCAR = "BUSCAR"       # el marcador objetivo no se ve: girar buscandolo
CENTRAR = "CENTRAR"     # se ve pero esta desalineado: girar sin avanzar
AVANZAR = "AVANZAR"     # alineado: avanzar hacia el marcador
LLEGADO = "LLEGADO"     # dentro de d_llegada: pausa y pasa al siguiente
OBSTACULO = "OBSTACULO" # LiDAR detecta algo muy cerca al frente
DETENIDO = "DETENIDO"   # parada de emergencia activa
FIN = "FIN"             # recorrio toda la secuencia


def limitar(valor, minimo, maximo):
    return max(minimo, min(maximo, valor))


def imagen_a_bgr(msg):
    """sensor_msgs/Image -> matriz BGR de OpenCV (sin cv_bridge)."""
    enc = msg.encoding.lower()
    buf = np.frombuffer(msg.data, dtype=np.uint8)
    try:
        if enc in ("bgr8", "rgb8"):
            img = buf.reshape(msg.height, msg.step)[:, :msg.width * 3].reshape(msg.height, msg.width, 3)
            return cv2.cvtColor(img, cv2.COLOR_RGB2BGR) if enc == "rgb8" else np.ascontiguousarray(img)
        if enc in ("bgra8", "rgba8"):
            img = buf.reshape(msg.height, msg.step)[:, :msg.width * 4].reshape(msg.height, msg.width, 4)
            return cv2.cvtColor(img, cv2.COLOR_BGRA2BGR if enc == "bgra8" else cv2.COLOR_RGBA2BGR)
        if enc in ("mono8", "8uc1"):
            img = buf.reshape(msg.height, msg.step)[:, :msg.width]
            return cv2.cvtColor(np.ascontiguousarray(img), cv2.COLOR_GRAY2BGR)
    except ValueError:
        return None
    return None


def crear_detector_aruco(nombre_diccionario):
    """Compatible con OpenCV 4.2 (Ubuntu 20.04) y con OpenCV >= 4.7 (ArucoDetector)."""
    aruco = cv2.aruco
    if not hasattr(aruco, nombre_diccionario):
        raise ValueError("Diccionario ArUco desconocido: %s" % nombre_diccionario)
    dic_id = getattr(aruco, nombre_diccionario)
    if hasattr(aruco, "getPredefinedDictionary"):
        diccionario = aruco.getPredefinedDictionary(dic_id)
    else:
        diccionario = aruco.Dictionary_get(dic_id)

    if hasattr(aruco, "DetectorParameters_create"):
        parametros = aruco.DetectorParameters_create()
    else:
        parametros = aruco.DetectorParameters()
    # Refinado subpixel de esquinas: pose mas estable.
    if hasattr(aruco, "CORNER_REFINE_SUBPIX"):
        parametros.cornerRefinementMethod = aruco.CORNER_REFINE_SUBPIX

    if hasattr(aruco, "ArucoDetector"):
        detector = aruco.ArucoDetector(diccionario, parametros)
        return lambda gris: detector.detectMarkers(gris)
    return lambda gris: aruco.detectMarkers(gris, diccionario, parameters=parametros)


def buscar_topico_imagen():
    topicos = rospy.get_published_topics()
    candidatos = [t for t, tipo in topicos if tipo == "sensor_msgs/Image"
                  and ("color" in t or "rgb" in t) and "debug" not in t and "depth" not in t]
    for preferido in ("/camera/color/image_raw", "/camera/rgb/image_raw"):
        if preferido in candidatos:
            return preferido
    return candidatos[0] if candidatos else "/camera/rgb/image_raw"


class NavegacionAruco(object):

    def __init__(self):
        gp = rospy.get_param
        self.etapa = str(gp("~etapa", "A")).upper()
        secuencia = str(gp("~secuencia", "0,1,2,3"))
        self.secuencia = [int(x) for x in secuencia.replace(";", ",").split(",") if x.strip() != ""]
        if not self.secuencia:
            raise ValueError("~secuencia no puede estar vacia")
        self.bucle = bool(gp("~bucle", False))
        self.tam_marcador = float(gp("~tam_marcador", 0.10))       # lado del marcador impreso (m)
        self.d_llegada = float(gp("~d_llegada", 0.40))             # distancia a la que se considera alcanzado (m)
        self.tol_ang = math.radians(float(gp("~tol_ang_deg", 6.0)))
        self.v_max = float(gp("~v_max", 0.12))
        self.w_max = float(gp("~w_max", 0.5))
        self.w_busqueda = float(gp("~w_busqueda", 0.35))
        self.k_v = float(gp("~k_v", 0.5))
        self.k_w = float(gp("~k_w", 1.5))
        self.t_perdido = float(gp("~t_perdido", 1.0))
        self.t_espera = float(gp("~t_espera", 2.0))
        self.d_seguridad = float(gp("~d_seguridad", 0.30))
        self.sector_frontal = math.radians(float(gp("~sector_frontal_deg", 20.0)))
        self.offset_lidar = float(gp("~offset_lidar_rad", 0.0))
        self.hfov = math.radians(float(gp("~hfov_deg", 60.0)))
        self.ancho_proc = int(gp("~ancho_proc", 640))
        self.publicar_debug = bool(gp("~publicar_debug", True))
        self.mostrar_ventana = bool(gp("~mostrar_ventana", False))
        self.topic_cmd = gp("~topic_cmd", "/cmd_vel")
        self.topic_scan = gp("~topic_scan", "/scan")
        self.topic_imagen = gp("~topic_imagen", "") or buscar_topico_imagen()
        self.topic_info = gp("~topic_info", "") or self.topic_imagen.rsplit("/", 1)[0] + "/camera_info"

        self.detectar = crear_detector_aruco(str(gp("~diccionario", "DICT_4X4_50")))
        s = self.tam_marcador / 2.0
        self.puntos_marcador = np.array([[-s, s, 0], [s, s, 0], [s, -s, 0], [-s, -s, 0]], dtype=np.float32)
        self.flag_pnp = getattr(cv2, "SOLVEPNP_IPPE_SQUARE", cv2.SOLVEPNP_ITERATIVE)

        self.lock = threading.Lock()
        self.K = None
        self.D = np.zeros(5)
        self.info_recibida = False
        self.deteccion = None          # (t, id, dist, rumbo) del marcador objetivo
        self.ids_visibles = []
        self.ultimo_rumbo = 0.0
        self.frente_min = None
        self.parada = False
        self.indice = 0
        self.estado = BUSCAR
        self.t_llegada = None
        self.v = 0.0
        self.w = 0.0
        self.motivo = ""
        self.vista = None
        self.t_telemetria = 0.0

        self.pub_cmd = rospy.Publisher(self.topic_cmd, Twist, queue_size=1)
        self.pub_estado = rospy.Publisher("/aruco/estado", String, queue_size=1)
        self.pub_debug = rospy.Publisher("/aruco/debug_image", Image, queue_size=1)
        rospy.Subscriber(self.topic_info, CameraInfo, self.cb_info, queue_size=1)
        rospy.Subscriber(self.topic_imagen, Image, self.cb_imagen, queue_size=1, buff_size=2 ** 24)
        rospy.Subscriber(self.topic_scan, LaserScan, self.cb_scan, queue_size=1)
        rospy.Subscriber("/aruco/parada", Bool, self.cb_parada, queue_size=1)
        rospy.Timer(rospy.Duration(0.1), self.bucle_control)
        rospy.on_shutdown(self.al_cerrar)

        rospy.loginfo("NAVEGACION ARUCO INICIADA | etapa=%s | secuencia=%s | imagen=%s | info=%s",
                      self.etapa, self.secuencia, self.topic_imagen, self.topic_info)

    # ---------------- Percepcion ----------------
    def cb_info(self, msg):
        with self.lock:
            self.K = np.array(msg.K, dtype=np.float64).reshape(3, 3)
            self.D = np.array(msg.D, dtype=np.float64) if len(msg.D) > 0 else np.zeros(5)
            self.info_ancho = msg.width
            if not self.info_recibida:
                rospy.loginfo("Calibracion de camara recibida (fx=%.1f fy=%.1f)", self.K[0, 0], self.K[1, 1])
            self.info_recibida = True

    def cb_parada(self, msg):
        self.parada = bool(msg.data)
        rospy.logwarn("PARADA DE EMERGENCIA %s", "ACTIVADA" if self.parada else "LIBERADA")

    def cb_scan(self, msg):
        r = np.array(msg.ranges, dtype=np.float32)
        ang = msg.angle_min + np.arange(len(r)) * msg.angle_increment + self.offset_lidar
        ang = np.arctan2(np.sin(ang), np.cos(ang))
        valido = np.isfinite(r) & (r > max(msg.range_min, 0.05)) & (r < msg.range_max)
        frente = valido & (np.abs(ang) <= self.sector_frontal)
        with self.lock:
            self.frente_min = float(r[frente].min()) if np.any(frente) else None

    def matriz_camara(self, ancho, alto, escala):
        with self.lock:
            K = None if self.K is None else self.K.copy()
            D = self.D.copy()
        if K is None:
            # Sin camera_info: aproximacion pinhole a partir del campo de vision horizontal.
            fx = (ancho / 2.0) / math.tan(self.hfov / 2.0)
            K = np.array([[fx, 0, ancho / 2.0], [0, fx, alto / 2.0], [0, 0, 1]], dtype=np.float64)
            return K, np.zeros(5)
        K[:2, :] *= escala
        return K, D

    # ---------------- Procesamiento ----------------
    def cb_imagen(self, msg):
        frame = imagen_a_bgr(msg)
        if frame is None:
            rospy.logwarn_throttle(5, "Codificacion de imagen no soportada: %s", msg.encoding)
            return
        escala = 1.0
        if frame.shape[1] > self.ancho_proc:
            escala = self.ancho_proc / float(frame.shape[1])
            frame = cv2.resize(frame, None, fx=escala, fy=escala, interpolation=cv2.INTER_AREA)
        alto, ancho = frame.shape[:2]
        gris = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        esquinas, ids, _ = self.detectar(gris)
        K, D = self.matriz_camara(ancho, alto, escala)

        objetivo = self.secuencia[min(self.indice, len(self.secuencia) - 1)]
        visibles = []
        deteccion = None
        if ids is not None:
            cv2.aruco.drawDetectedMarkers(frame, esquinas, ids)
            for c, marker_id in zip(esquinas, ids.flatten()):
                marker_id = int(marker_id)
                visibles.append(marker_id)
                ok, rvec, tvec = cv2.solvePnP(self.puntos_marcador, c.reshape(4, 2).astype(np.float32), K, D,
                                              flags=self.flag_pnp)
                if not ok:
                    continue
                x, z = float(tvec[0][0]), float(tvec[2][0])
                dist = math.hypot(x, z)
                rumbo = math.atan2(x, z)   # > 0: marcador a la derecha de la camara
                if marker_id == objetivo:
                    deteccion = (time.time(), marker_id, dist, rumbo)
                    if hasattr(cv2, "drawFrameAxes"):
                        cv2.drawFrameAxes(frame, K, D, rvec, tvec, self.tam_marcador * 0.6)
                    cx, cy = c.reshape(4, 2).mean(axis=0)
                    cv2.circle(frame, (int(cx), int(cy)), 8, (0, 255, 0), -1)
                    cv2.putText(frame, "OBJ %d  %.2fm  %+.0fdeg" % (marker_id, dist, math.degrees(rumbo)),
                                (int(cx) - 70, int(cy) - 18), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (0, 255, 0), 2)

        with self.lock:
            self.ids_visibles = sorted(set(visibles))
            if deteccion is not None:
                self.deteccion = deteccion
                self.ultimo_rumbo = deteccion[3]

        self.dibujar_hud(frame, ancho)
        with self.lock:
            self.vista = frame
        if self.publicar_debug and self.pub_debug.get_num_connections() > 0:
            out = Image()
            out.header = msg.header
            out.height, out.width = frame.shape[:2]
            out.encoding = "bgr8"
            out.step = out.width * 3
            out.data = frame.tobytes()
            self.pub_debug.publish(out)

    def dibujar_hud(self, frame, ancho):
        cv2.line(frame, (ancho // 2, 0), (ancho // 2, frame.shape[0]), (255, 255, 0), 1)
        paso = "%d/%d" % (min(self.indice + 1, len(self.secuencia)), len(self.secuencia))
        texto = "%s | etapa %s | obj %s (%s) | v=%.2f w=%.2f" % (
            self.estado, self.etapa, self.objetivo_actual(), paso, self.v, self.w)
        cv2.rectangle(frame, (0, 0), (frame.shape[1], 26), (0, 0, 0), -1)
        cv2.putText(frame, texto, (8, 18), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1)
        if not self.info_recibida:
            cv2.putText(frame, "sin camera_info: distancia aproximada", (8, 46),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 200, 255), 1)

    def objetivo_actual(self):
        if self.indice >= len(self.secuencia):
            return "-"
        return str(self.secuencia[self.indice])

    # ---------------- Decision + control ----------------
    def bucle_control(self, _evt):
        ahora = time.time()
        with self.lock:
            det = self.deteccion
            frente = self.frente_min
            ultimo_rumbo = self.ultimo_rumbo
        v, w, motivo = 0.0, 0.0, ""

        if self.parada:
            self.estado, motivo = DETENIDO, "parada de emergencia"
        elif self.estado == FIN:
            motivo = "secuencia completada"
        elif self.estado == LLEGADO:
            motivo = "en el punto %s" % self.objetivo_actual()
            if ahora - self.t_llegada >= self.t_espera:
                self.avanzar_secuencia()
        else:
            visible = det is not None and ahora - det[0] <= self.t_perdido
            if not visible:
                self.estado = BUSCAR
                # Gira hacia el lado donde se vio por ultima vez (+w = izquierda en ROS).
                w = -self.w_busqueda if ultimo_rumbo > 0 else self.w_busqueda
                motivo = "buscando marcador %s" % self.objetivo_actual()
            else:
                _, marker_id, dist, rumbo = det
                if dist <= self.d_llegada:
                    self.estado, self.t_llegada = LLEGADO, ahora
                    rospy.loginfo("PUNTO ALCANZADO | marcador=%d | dist=%.2f m", marker_id, dist)
                    motivo = "llegada"
                else:
                    w = limitar(-self.k_w * rumbo, -self.w_max, self.w_max)
                    if abs(rumbo) > self.tol_ang:
                        self.estado, motivo = CENTRAR, "alineando"
                    else:
                        self.estado = AVANZAR
                        v = limitar(self.k_v * (dist - self.d_llegada), 0.0, self.v_max)
                        v *= max(0.0, math.cos(rumbo))
                        motivo = "avanzando"
                    if v > 0 and frente is not None and frente < self.d_seguridad:
                        v, self.estado, motivo = 0.0, OBSTACULO, "obstaculo a %.2f m" % frente

        # Reglas de seguridad por etapa.
        if self.etapa == "A":
            v, w = 0.0, 0.0
        elif self.etapa == "B":
            v = 0.0

        self.v, self.w, self.motivo = v, w, motivo
        cmd = Twist()
        cmd.linear.x = v
        cmd.angular.z = w
        self.pub_cmd.publish(cmd)
        self.pub_estado.publish(String(data=self.estado))
        self.emitir_telemetria(det, frente, ahora)

    def avanzar_secuencia(self):
        self.indice += 1
        with self.lock:
            self.deteccion = None
        if self.indice >= len(self.secuencia):
            if self.bucle:
                self.indice = 0
            else:
                self.estado = FIN
                rospy.loginfo("SECUENCIA COMPLETADA")
                return
        self.estado = BUSCAR
        rospy.loginfo("SIGUIENTE OBJETIVO | marcador=%s", self.objetivo_actual())

    def emitir_telemetria(self, det, frente, ahora):
        if ahora - self.t_telemetria < 0.5:
            return
        self.t_telemetria = ahora
        visible = det is not None and ahora - det[0] <= self.t_perdido
        datos = {
            "etapa": self.etapa,
            "estado": self.estado,
            "objetivo": self.objetivo_actual(),
            "paso": "%d/%d" % (min(self.indice + 1, len(self.secuencia)), len(self.secuencia)),
            "visibles": ",".join(str(i) for i in self.ids_visibles) or "-",
            "dist_m": round(det[2], 3) if visible else None,
            "rumbo_deg": round(math.degrees(det[3]), 1) if visible else None,
            "v": round(self.v, 3),
            "w": round(self.w, 3),
            "frente_m": round(frente, 2) if frente is not None else None,
            "motivo": self.motivo,
        }
        print("@telemetria " + json.dumps(datos), flush=True)

    def al_cerrar(self):
        rospy.loginfo("Cerrando: enviando velocidad cero")
        for _ in range(5):
            self.pub_cmd.publish(Twist())
            time.sleep(0.05)


def main():
    rospy.init_node("navegacion_aruco")
    nodo = NavegacionAruco()
    if not nodo.mostrar_ventana:
        rospy.spin()
        return
    # Visor local (solo con pantalla fisica en el robot: DISPLAY=:0).
    while not rospy.is_shutdown():
        with nodo.lock:
            vista = None if nodo.vista is None else nodo.vista.copy()
        if vista is not None:
            cv2.imshow("Navegacion ArUco", vista)
        tecla = cv2.waitKey(30) & 0xFF
        if tecla == ord(" "):
            nodo.parada = not nodo.parada
        elif tecla in (27, ord("q")):
            rospy.signal_shutdown("cerrado por el usuario")
    cv2.destroyAllWindows()


if __name__ == "__main__":
    try:
        main()
    except rospy.ROSInterruptException:
        pass
