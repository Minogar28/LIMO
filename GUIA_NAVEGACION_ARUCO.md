# Navegación mediante marcadores ArUco con el LIMO

Objetivo del proyecto: diseñar, implementar y validar una solución robótica que use información visual para reconocer elementos del entorno y decidir sola cómo moverse. En este caso los elementos son marcadores ArUco pegados en el espacio de prueba, y la tarea es reconocerlos y desplazarse entre ellos como puntos de referencia, en un orden definido.

La guía está escrita para el panel de este repositorio (`BACKEND` + `FRONTEND`). El script de referencia ya viene cargado en la biblioteca de la Parte 3 con el nombre "Navegación por marcadores ArUco"; su código está en `BACKEND/assets/navegacion_aruco_limo.py`.

---

## 1. Arquitectura

El sistema se divide en cuatro etapas que corren dentro de un solo nodo ROS (`navegacion_aruco`) en el robot:

```mermaid
flowchart LR
    subgraph Percepción
      CAM[Cámara DaBai<br/>/camera/rgb/image_raw] --> IMG
      INFO[/camera/rgb/camera_info/] --> IMG
      LIDAR[LiDAR<br/>/scan] --> SEG
    end
    subgraph Procesamiento
      IMG[Detección ArUco<br/>+ pose con solvePnP] --> DIST[distancia y rumbo<br/>al marcador objetivo]
      SEG[mínimo frontal ±20°]
    end
    subgraph Decisión
      DIST --> FSM[Máquina de estados<br/>BUSCAR · CENTRAR · AVANZAR · LLEGADO · FIN]
      SEG --> FSM
    end
    subgraph Control
      FSM --> CMD[Twist en /cmd_vel]
    end
    FSM --> TEL["@telemetria + /aruco/debug_image"]
```

El panel en la PC no participa en el lazo de control. Se encarga de arrancar los nodos, subir el script por SFTP, ejecutarlo, mostrar la cámara y el LiDAR en el navegador y leer la telemetría. Si se cae el Wi-Fi, el script sigue corriendo en el robot; por eso la parada por LiDAR vive en el script y no en el panel.

## 2. Requisitos

En el robot (Ubuntu 20.04, ROS Noetic):

- OpenCV con el módulo `aruco`. Comprobarlo por SSH:
  ```bash
  python3 -c "import cv2; print(cv2.__version__, hasattr(cv2, 'aruco'))"
  ```
  Si imprime `False`, instalar `sudo apt install python3-opencv` o, sin internet de por medio, `pip3 install --user opencv-contrib-python==4.2.0.34`. El script funciona tanto con la API vieja (4.2, `detectMarkers`) como con la nueva (≥ 4.7, `ArucoDetector`).
- `numpy`, `rospy` y los mensajes estándar, que ya vienen con ROS.
- Driver de la cámara Orbbec DaBai (`astra_camera`) publicando imagen y `camera_info`.

En la PC: Node.js ≥ 18.18 y el panel corriendo con `npm run dev` desde la raíz del proyecto.

## 3. Preparar los marcadores

Se usa el diccionario `DICT_4X4_50`: patrones de 4×4 celdas, fáciles de detectar a distancia y con IDs del 0 al 49. Para generarlos (en la PC o en el robot):

```python
import cv2

aruco = cv2.aruco
dic = aruco.getPredefinedDictionary(aruco.DICT_4X4_50) if hasattr(aruco, "getPredefinedDictionary") \
    else aruco.Dictionary_get(aruco.DICT_4X4_50)
for i in range(4):
    img = aruco.generateImageMarker(dic, i, 600) if hasattr(aruco, "generateImageMarker") \
        else aruco.drawMarker(dic, i, 600)
    img = cv2.copyMakeBorder(img, 80, 80, 80, 80, cv2.BORDER_CONSTANT, value=255)  # margen blanco
    cv2.imwrite("aruco_%d.png" % i, img)
```

Al imprimir hay tres cosas que afectan directamente la precisión:

1. Medir con regla el lado del cuadrado negro (sin el margen blanco) y pasarlo en metros como `_tam_marcador`. Un error de 1 cm en un marcador de 10 cm es un 10 % de error en la distancia estimada.
2. Pegar el marcador sobre cartón rígido. Si se curva, la pose sale ruidosa.
3. Colocarlo vertical y aproximadamente a la altura de la cámara (unos 15–25 cm del suelo en el LIMO). Si queda muy alto, sale del cuadro cuando el robot se acerca.

El margen blanco no es decorativo: sin él el detector no encuentra el borde exterior.

## 4. Calibración de la cámara

La distancia se calcula con `solvePnP`, que necesita la matriz intrínseca `K` y los coeficientes de distorsión `D`. El script los toma de `camera_info`. Para verificar que la DaBai los publica:

```bash
rostopic echo -n 1 /camera/rgb/camera_info | head -20
```

Si `K` aparece en ceros o el tópico no existe, el script usa una aproximación con el campo de visión horizontal (`_hfov_deg`, 60° por defecto) y lo avisa en la imagen anotada. Para medir distancias con fiabilidad conviene calibrar con el paquete estándar de ROS y un tablero de ajedrez impreso:

```bash
rosrun camera_calibration cameracalibrator.py --size 8x6 --square 0.025 \
  image:=/camera/rgb/image_raw camera:=/camera/rgb
```

## 5. Flujo de trabajo en el panel

1. **Conexión SSH** con la IP del LIMO.
2. **Paso 1** roscore, **Paso 2** base + LiDAR, **Paso 3** cámara DaBai.
3. **Paso 4** (opcional) calibrar la orientación del LiDAR con una caja al frente. El offset que resulte se puede añadir a los argumentos con el botón "Usar offset LiDAR calibrado".
4. En **Sensores en vivo** confirmar que la cámara y el LiDAR se ven en el navegador. El visor de cámara deja elegir el tópico; cuando el script está corriendo aparece `/aruco/debug_image`, que trae los marcadores dibujados, el objetivo actual y el estado.
5. En **Parte 3 · Scripts Python** seleccionar "Navegación por marcadores ArUco", revisar los argumentos y pulsar "Subir al robot y ejecutar". Para tus propios scripts usa "+ Subir script Python": escribe de qué trata, adjunta el `.py` y, si quieres, deja argumentos por defecto.
6. Mientras corre, el panel muestra la telemetría (estado, objetivo, distancia, rumbo, velocidades) y la consola en vivo con el filtro "Script".
7. "Detener" envía SIGINT (el script publica velocidad cero al cerrar). "Parada de emergencia" además publica `Twist` en cero a 20 Hz durante 3 s.

El panel sube el archivo al robot en cada ejecución (`~/.limo_panel/scripts/<id>.py`), así que basta con editar o reemplazar el script en la biblioteca para probar otra versión. La biblioteca se guarda en la PC, en `BACKEND/data/scripts/`.

## 6. Diseño del algoritmo

### 6.1 Detección y pose

Cada imagen se pasa a escala de grises y se buscan marcadores. Para el marcador que toca visitar se resuelve la pose con `solvePnP` (método `IPPE_SQUARE`, pensado para cuadrados planos), usando las cuatro esquinas detectadas y las coordenadas reales del marcador (±`tam_marcador`/2).

De la traslación `t = (x, y, z)` en el marco de la cámara (x a la derecha, z hacia adelante) salen las dos magnitudes que usa el control:

- distancia: `d = √(x² + z²)`
- rumbo: `θ = atan2(x, z)`, positivo si el marcador está a la derecha.

La componente vertical `y` se ignora porque el robot se mueve en el plano.

### 6.2 Máquina de estados

| Estado | Condición de entrada | Acción |
|---|---|---|
| BUSCAR | el objetivo no se ve hace más de `t_perdido` | gira a `w_busqueda` hacia el lado donde se vio por última vez |
| CENTRAR | se ve y \|θ\| > `tol_ang_deg` | gira sin avanzar |
| AVANZAR | se ve y está alineado | avanza y corrige el rumbo |
| OBSTACULO | AVANZAR con algo a menos de `d_seguridad` al frente | v = 0, sigue corrigiendo el giro |
| LLEGADO | d ≤ `d_llegada` | se detiene `t_espera` segundos y pasa al siguiente ID |
| FIN | se recorrió la secuencia (y `bucle` es falso) | queda quieto |
| DETENIDO | `/aruco/parada` = true | queda quieto hasta liberar |

### 6.3 Ley de control

Es un control proporcional con saturación, ejecutado a 10 Hz:

```
w = sat(−k_w · θ, ±w_max)                         # +w en ROS gira a la izquierda
v = sat(k_v · (d − d_llegada), 0, v_max) · cos θ   # solo en AVANZAR
```

El factor `cos θ` frena el avance cuando el robot todavía no apunta bien al marcador, lo que evita trayectorias en arco. El signo de `w` es negativo porque un marcador a la derecha (θ > 0) exige girar a la derecha.

### 6.4 Seguridad

- Freno por LiDAR: se toma el mínimo de `/scan` en ±20° alrededor del frente (aplicando `_offset_lidar_rad`). Si es menor que `d_seguridad`, v se fuerza a cero. `d_llegada` (0,40 m) debe quedar por encima de `d_seguridad` (0,30 m); si no, el robot nunca llegaría a un marcador pegado en una pared.
- Etapas: con `_etapa:=A` el script publica siempre v = w = 0; con `B`, v = 0. Así se valida la percepción y el giro antes de dejarlo avanzar.
- Al cerrar (`rospy.on_shutdown`) publica cinco veces `Twist()` en cero.

## 7. Parámetros

Se pasan en el campo de argumentos del panel con la forma `_nombre:=valor`.

| Parámetro | Por defecto | Qué controla |
|---|---|---|
| `_etapa` | `A` | A: solo percepción · B: solo giro · C: navegación completa |
| `_secuencia` | `0,1,2,3` | IDs a visitar, en orden |
| `_bucle` | `false` | volver al primer ID al terminar |
| `_diccionario` | `DICT_4X4_50` | diccionario ArUco impreso |
| `_tam_marcador` | `0.10` | lado del marcador en metros |
| `_d_llegada` | `0.40` | distancia a la que se da por alcanzado el punto (m) |
| `_tol_ang_deg` | `6` | tolerancia de alineación |
| `_v_max` / `_w_max` | `0.12` / `0.5` | límites de velocidad (m/s, rad/s) |
| `_w_busqueda` | `0.35` | velocidad de giro buscando (rad/s) |
| `_k_v` / `_k_w` | `0.5` / `1.5` | ganancias proporcionales |
| `_t_perdido` | `1.0` | segundos sin ver el marcador antes de volver a BUSCAR |
| `_t_espera` | `2.0` | pausa en cada punto (s) |
| `_d_seguridad` | `0.30` | distancia de frenado por LiDAR (m) |
| `_offset_lidar_rad` | `0.0` | offset del Paso 4 (0 o 3.14159) |
| `_topic_imagen` / `_topic_info` | automático | tópicos de cámara |
| `_hfov_deg` | `60` | FOV usado solo si no hay `camera_info` |
| `_ancho_proc` | `640` | ancho al que se reduce la imagen para procesar |
| `_mostrar_ventana` | `false` | `cv2.imshow` en la pantalla física del robot |

Para empezar en etapa C se recomiendan velocidades bajas (`_v_max:=0.08 _w_max:=0.4`) y subirlas cuando el comportamiento sea estable. Si el robot oscila al centrar, bajar `_k_w` o subir `_tol_ang_deg`.

## 8. Validación

### 8.1 Protocolo por etapas

1. **Etapa A, percepción.** Robot quieto. Mover un marcador frente a la cámara y comprobar en la telemetría que `visibles`, `dist_m` y `rumbo_deg` responden. Medir con cinta la distancia real para las pruebas 8.2.
2. **Etapa B, giro.** Poner el marcador objetivo a un lado. El robot debe girar hacia él y detenerse alineado. Si gira al revés, hay un problema de signo (cámara invertida o `rumbo` con el signo cambiado).
3. **Etapa C, navegación.** Primero con un solo marcador (`_secuencia:=0`), luego con el recorrido completo. Probar también el freno: atravesar una caja entre el robot y el marcador.

### 8.2 Pruebas y métricas

Las mediciones salen de la telemetría. Cada línea `@telemetria` queda en el log del robot, así que se puede exportar después de cada corrida:

```bash
grep '@telemetria' ~/.limo_panel/logs/userScript.log | sed 's/.*@telemetria //' > corrida_01.jsonl
```

| Prueba | Cómo se hace | Métrica |
|---|---|---|
| Alcance de detección | marcador a 0,5 / 1 / 1,5 / 2 / 2,5 m, 20 s cada uno | % de tiempo con el ID en `visibles` |
| Precisión de distancia | comparar `dist_m` con cinta métrica en esas mismas posiciones | error absoluto y relativo |
| Ángulo máximo | rotar el marcador respecto a la cámara (0°, 30°, 45°, 60°) | ¿se sigue detectando? |
| Llegada | 10 corridas hacia un marcador a 1,5 m | error final de distancia respecto a `d_llegada` y desviación lateral |
| Recorrido completo | 10 corridas con 3–4 marcadores | tasa de éxito, tiempo total, número de veces que entró en BUSCAR |
| Seguridad | obstáculo a mitad del recorrido | distancia a la que frenó vs `d_seguridad` |
| Iluminación | repetir el alcance con luz natural, artificial y baja | % de detección |

Una tabla de resultados para el informe puede quedar así:

| Corrida | Secuencia | Éxito | Tiempo (s) | Error final (cm) | Pérdidas del marcador | Observaciones |
|---|---|---|---|---|---|---|
| 1 | 0-1-2 | | | | | |

### 8.3 Grabación

Para reproducir una prueba sin el robot, grabar un bag con lo necesario:

```bash
rosbag record -O prueba_aruco.bag /camera/rgb/image_raw /camera/rgb/camera_info /scan /cmd_vel /aruco/estado
```

## 9. Escribir scripts propios para el panel

Cualquier `.py` que se suba a la Parte 3 se ejecuta como `python3 -u script.py <argumentos>` con el entorno ROS cargado. Para que se integre bien con el panel:

- Leer la configuración con `rospy.get_param("~nombre", defecto)`; así los argumentos `_nombre:=valor` del panel le llegan.
- Registrar `rospy.on_shutdown` y publicar `Twist()` en cero ahí. El botón "Detener" envía SIGINT.
- Imprimir telemetría con `print("@telemetria " + json.dumps({...}), flush=True)`. El panel muestra cada clave; si una se llama `estado`, aparece destacada.
- Publicar una imagen anotada (`sensor_msgs/Image`, `bgr8`) en un tópico propio, por ejemplo `/mi_script/debug_image`, para verla en "Sensores en vivo".
- No usar `cv2.imshow` salvo que se marque "Abrir ventanas OpenCV en la pantalla del robot"; por SSH no hay pantalla y el script fallaría.
- Usar `/cmd_vel` para mover la base: es el tópico que la parada de emergencia pone a cero (configurable con `CMD_VEL_TOPIC` en `BACKEND/.env`).

Solo puede haber un script corriendo a la vez, porque todos comparten `/cmd_vel`.

## 10. Problemas frecuentes

| Síntoma | Causa probable | Qué hacer |
|---|---|---|
| `AttributeError: module 'cv2' has no attribute 'aruco'` | OpenCV sin módulo contrib | ver sección 2 |
| `visibles` siempre vacío | diccionario distinto al impreso, sin margen blanco, reflejos | revisar `_diccionario`, reimprimir con margen, cambiar ángulo de la luz |
| Distancia con error grande y constante | `_tam_marcador` mal medido o sin `camera_info` | medir el cuadrado negro; calibrar la cámara |
| El robot gira al lado contrario | signo del rumbo | probar en etapa B; revisar si la imagen viene espejada |
| Oscila al centrar | `k_w` alto o tolerancia muy fina | bajar `_k_w` a 1.0 o subir `_tol_ang_deg` |
| Se queda en OBSTACULO cerca de la pared | `d_llegada` ≤ `d_seguridad` | dejar `d_llegada` al menos 10 cm por encima |
| No se ve la cámara en el panel | driver apagado o tópico equivocado | Paso 3 y elegir el tópico con ↻ |
| El LiDAR aparece girado 180° | LiDAR montado al revés | Paso 4 y aplicar el offset calibrado |
