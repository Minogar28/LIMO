#!/usr/bin/env python3
import rospy
import math
import subprocess
import threading
import queue
import os
import random
import wave
import struct
from sensor_msgs.msg import LaserScan
from geometry_msgs.msg import Twist

# Intentar importar gTTS; si no está disponible, cae a espeak
try:
    from gtts import gTTS
    HAS_GTTS = True
except ImportError:
    HAS_GTTS = False

FRASES_OBSTACULO = [
    "Miguelito, he encontrado un obstáculo",
    "Cuidado, hay un bloqueo al frente",
    "Camino obstruido, iniciando maniobra de búsqueda"
]

class RecuperacionRotacion360:
    def __init__(self):
        rospy.init_node('reto7_rotacion_360', anonymous=True)
        
        self.cmd_pub = rospy.Publisher('/cmd_vel', Twist, queue_size=10)
        self.scan_sub = rospy.Subscriber('/scan', LaserScan, self.scan_callback)
        
        # Parámetros de control
        self.distancia_segura = 0.3
        self.estado = 'AVANZAR'
        self.estado_anterior = None  # Evita repetir frases en el mismo estado
        
        self.velocidad_giro = 0.5   # rad/s
        self.angulo_girado = 0.0    # Acumulador para los 360 grados (2 * pi rad)
        self.tiempo_ultima_logica = None
        self.alerta_callejon_emitida = False
        
        self.twist_cmd = Twist()
        self.ultima_lectura = rospy.Time.now()

        # Debe ser extensión .wav porque se genera con la librería 'wave' de Python
        self.ruta_beep = "/home/agilex/Downloads/beep.wav"
        self._generar_beep_local()

        # --- Cola de Voz Persistente ---
        self.cola_voz = queue.Queue()
        self.hilo_voz = threading.Thread(target=self._worker_voz, daemon=True)
        self.hilo_voz.start()
        
        rospy.loginfo("Nodo iniciado. Modo: Avanzar, rotación 360°, alerta de callejón y voz dinámica.")

    def _generar_beep_local(self):
        """Genera un archivo WAV de tono de alerta breve (800Hz, 0.15s) sin dependencias externas."""
        if not os.path.exists(self.ruta_beep):
            try:
                # Crear carpeta si no existe
                os.makedirs(os.path.dirname(self.ruta_beep), exist_ok=True)
                
                sample_rate = 48000
                duration = 0.15  # segundos
                freq = 800.0     # Hz
                num_samples = int(sample_rate * duration)
                
                with wave.open(self.ruta_beep, 'w') as wav_file:
                    wav_file.setnchannels(2)  # Estéreo
                    wav_file.setsampwidth(2)  # 16-bit
                    wav_file.setframerate(sample_rate)
                    
                    data = bytearray()
                    for i in range(num_samples):
                        sample = int(32767.0 * 0.5 * math.sin(2.0 * math.pi * freq * i / sample_rate))
                        sample_bytes = struct.pack('<h', sample)
                        data.extend(sample_bytes * 2)  # Duplicar para 2 canales
                    wav_file.writeframes(data)
                rospy.loginfo(f"Archivo de beep generado correctamente en: {self.ruta_beep}")
            except Exception as e:
                rospy.logwarn(f"No se pudo crear beep local: {e}")

    def _reproducir_beep(self):
        """Reproduce el efecto de sonido de alerta probando múltiples dispositivos ALSA."""
        if os.path.exists(self.ruta_beep):
            # Intento 1: Dispositivo ALSA por defecto
            res = subprocess.run(['aplay', self.ruta_beep], capture_output=True)
            if res.returncode != 0:
                # Intento 2: Tarjeta física directa
                subprocess.run(['aplay', '-D', 'plughw:0,0', self.ruta_beep],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        else:
            rospy.logwarn(f"No se encontró el archivo de beep en {self.ruta_beep}")

    def _worker_voz(self):
        """Worker de voz: reproduce el beep de aviso y luego la frase por gTTS o espeak."""
        while not rospy.is_shutdown():
            try:
                texto = self.cola_voz.get(timeout=1)
                
                # 1. Reproducir pitido de alerta previo a la frase
                self._reproducir_beep()

                exito_reproduccion = False
                
                # 2. Intentar reproducción con gTTS
                if HAS_GTTS:
                    try:
                        hash_id = abs(hash(texto))
                        archivo_mp3 = f"/tmp/voz_{hash_id}.mp3"
                        archivo_wav = f"/tmp/voz_{hash_id}.wav"
                        
                        if not os.path.exists(archivo_wav):
                            tts = gTTS(text=texto, lang='es', tld='com.co', slow=False)
                            tts.save(archivo_mp3)
                            
                            cmd_ffmpeg = f"ffmpeg -y -i {archivo_mp3} -ac 2 -ar 48000 {archivo_wav}"
                            subprocess.run(cmd_ffmpeg, shell=True, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                        
                        res = subprocess.run(['aplay', archivo_wav], capture_output=True, text=True)
                        if res.returncode == 0:
                            exito_reproduccion = True
                        else:
                            res2 = subprocess.run(['aplay', '-D', 'plughw:0,0', archivo_wav], capture_output=True, text=True)
                            if res2.returncode == 0:
                                exito_reproduccion = True
                    except Exception as e:
                        rospy.logwarn(f"gTTS fallo: {e}. Usando espeak...")

                # 3. Fallback a espeak en español latino
                if not exito_reproduccion:
                    cmd_espeak = ['espeak', '-v', 'es-la+f3', '-s', '140', texto]
                    subprocess.run(cmd_espeak, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

                self.cola_voz.task_done()
            except queue.Empty:
                continue
            except Exception as e:
                rospy.logerr(f"Error en worker de voz: {e}")

    def hablar(self, texto):
        if self.cola_voz.qsize() < 2:
            self.cola_voz.put(texto)

    def procesar_sector(self, sector, msg):
        lecturas_validas = [r for r in sector if not math.isnan(r) and not math.isinf(r) and (msg.range_min <= r <= msg.range_max)]
        return min(lecturas_validas) if lecturas_validas else 0.0

    def scan_callback(self, msg):
        self.ultima_lectura = rospy.Time.now()
        total_rays = len(msg.ranges)
        tercio = total_rays // 3
        
        # Lectura de los 3 sectores principales
        sector_izq = msg.ranges[2*tercio:]
        sector_frente = msg.ranges[tercio:2*tercio]
        sector_der = msg.ranges[:tercio]
        
        dist_frente = self.procesar_sector(sector_frente, msg)
        dist_izq = self.procesar_sector(sector_izq, msg)
        dist_der = self.procesar_sector(sector_der, msg)
        
        self.logica_reactiva(dist_frente, dist_izq, dist_der)
        
    def logica_reactiva(self, dist_frente, dist_izq, dist_der):
        tiempo_actual = rospy.Time.now()
        
        if self.tiempo_ultima_logica is None:
            dt = 0.0
        else:
            dt = (tiempo_actual - self.tiempo_ultima_logica).to_sec()
        self.tiempo_ultima_logica = tiempo_actual

        if self.estado == 'BLOQUEADO':
            self.detener_robot()
            rospy.logwarn_throttle(2, "Robot bloqueado (360° completados sin salida).")
            return

        if self.estado == 'AVANZAR':
            if dist_frente >= self.distancia_segura:
                self.twist_cmd.linear.x = 0.15
                self.twist_cmd.angular.z = 0.0
            else:
                self.estado = 'GIRANDO'
                self.angulo_girado = 0.0
                self.alerta_callejon_emitida = False
                self.twist_cmd.linear.x = 0.0
                self.twist_cmd.angular.z = self.velocidad_giro
                rospy.loginfo("Obstáculo detectado. Iniciando giro de 360°.")
                
                if self.estado != self.estado_anterior:
                    frase = random.choice(FRASES_OBSTACULO)
                    self.hablar(frase)
                    self.estado_anterior = 'GIRANDO'
                
        elif self.estado == 'GIRANDO':
            if dist_frente >= self.distancia_segura:
                self.estado = 'AVANZAR'
                self.angulo_girado = 0.0
                self.twist_cmd.linear.x = 0.15
                self.twist_cmd.angular.z = 0.0
                rospy.loginfo("Salida encontrada.")
                
                if self.estado != self.estado_anterior:
                    self.hablar("Miguelito, encontré una salida")
                    self.estado_anterior = 'AVANZAR'
            else:
                self.angulo_girado += self.velocidad_giro * dt
                
                # Evaluación a los 180° (pi rad): Detección de callejón sin salida
                if self.angulo_girado >= math.pi and not self.alerta_callejon_emitida:
                    if dist_frente < self.distancia_segura and dist_izq < self.distancia_segura and dist_der < self.distancia_segura:
                        rospy.logwarn("Callejón sin salida detectado a los 180°.")
                        self.hablar("Parece que estoy atrapado en un callejón")
                        self.alerta_callejon_emitida = True

                # Verificación final de vuelta completa de 360° (2 * pi rad)
                if self.angulo_girado >= (2 * math.pi):
                    self.estado = 'BLOQUEADO'
                    self.detener_robot()
                    rospy.logwarn("Se completó la vuelta de 360° sin salida. Robot detenido.")
                    self.hablar("Miguelito, no encontré salida tras dar una vuelta completa")
                else:
                    self.twist_cmd.linear.x = 0.0
                    self.twist_cmd.angular.z = self.velocidad_giro
                    
        self.cmd_pub.publish(self.twist_cmd)

    def detener_robot(self):
        self.twist_cmd.linear.x = 0.0
        self.twist_cmd.angular.z = 0.0
        self.cmd_pub.publish(self.twist_cmd)

    def loop(self):
        rate = rospy.Rate(10)
        while not rospy.is_shutdown():
            if (rospy.Time.now() - self.ultima_lectura).to_sec() > 0.5:
                rospy.logwarn_throttle(2, "Pérdida de datos del LiDAR.")
                self.detener_robot()
            rate.sleep()

if __name__ == '__main__':
    try:
        nodo = RecuperacionRotacion360()
        nodo.loop()
    except rospy.ROSInterruptException:
        pass
    finally:
        pub = rospy.Publisher('/cmd_vel', Twist, queue_size=10)
        pub.publish(Twist())
