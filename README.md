# LIMO Control Panel

Panel web que corre en tu PC con Windows y controla un **AgileX LIMO Pro (Ubuntu 20.04 + ROS Noetic)** por SSH.
Reemplaza las 4 terminales de la guía: roscore → base + LiDAR → cámara DaBai → verificación/calibración → **Parte 3: biblioteca de scripts Python** que se suben y ejecutan en el robot. Además muestra la cámara y el LiDAR en vivo en el navegador y ajusta la cámara con `v4l2-ctl`.

## Parte 3 · Scripts Python

- "+ Subir script Python": nombre (de qué trata), descripción, argumentos ROS por defecto y el archivo `.py`. Se guarda en la PC en `BACKEND/data/scripts/` (configurable con `SCRIPTS_LIBRARY_DIR`).
- "Subir al robot y ejecutar": copia el archivo por SFTP a `~/.limo_panel/scripts/<id>.py` y lo lanza con el entorno ROS (`python3 -u script.py _param:=valor …`). Requiere roscore. Solo un script a la vez.
- "Detener" envía SIGINT; "Parada de emergencia" además publica `Twist` en cero en `CMD_VEL_TOPIC` durante 3 s.
- Telemetría: cualquier línea `@telemetria {"clave": valor}` que imprima el script aparece en el panel.
- La primera vez se precargan dos ejemplos desde `BACKEND/assets/`: navegación por marcadores ArUco y el seguidor de personas.

Guía del proyecto ArUco (diseño, implementación y validación): [GUIA_NAVEGACION_ARUCO.md](GUIA_NAVEGACION_ARUCO.md).

## Sensores en vivo

- Cámara: el backend lanza en el robot un pequeño puente Python que se suscribe al tópico elegido, reduce resolución/fps y envía JPEG; el navegador lo recibe como MJPEG (`GET /api/stream/camera?topic=…`). Sirve cualquier `sensor_msgs/Image`, incluidas las imágenes anotadas que publiquen tus scripts.
- LiDAR: `/scan` reducido a ~360 puntos a 5 Hz por Server-Sent Events (`GET /api/stream/lidar`) y dibujado en un canvas polar, con el offset de calibración aplicado.
- Los puentes se comparten entre pestañas y se cierran solos cuando nadie está mirando.

## Arranque rápido (Windows · PowerShell)

```powershell
cd "C:\Users\USUARIO\Desktop\PERSONAL PROJECTS\BOT LIMO"
npm run install:all                      # una sola vez
Copy-Item server\.env.example server\.env  # edita LIMO_HOST con la IP del robot
npm run dev                              # backend :4180 + frontend :5173
```

Abre **http://localhost:5173**. Para correrlos por separado: `npm run dev:server` y `npm run dev:client` en dos terminales.

Requisitos: Node.js ≥ 18.18 en Windows. En el robot: `openssh-server`, `v4l-utils` (`sudo apt install v4l-utils`) y OpenCV para Python 3 (`python3-opencv`, con `cv2.aruco` para el ejemplo ArUco).

## Estructura

```
BOT LIMO/
├─ package.json                  # scripts raíz (concurrently)
├─ server/                       # Node + Express + ws + ssh2 + zod
│  ├─ .env.example · package.json · tsconfig.json
│  └─ src/
│     ├─ index.ts                # http + WebSocket + apagado limpio
│     ├─ app.ts                  # express, cors, rutas, errores
│     ├─ container.ts            # composition root (inyección de dependencias)
│     ├─ config/env.ts           # .env validado con zod
│     ├─ controllers/            # PRESENTACIÓN: valida con zod y responde
│     │  ├─ ConnectionController.ts · LimoController.ts · CameraController.ts
│     │  ├─ RealtimeGateway.ts   # transporte WebSocket
│     │  ├─ schemas.ts · httpResponse.ts
│     ├─ routes/                 # index · connection · limo · camera
│     ├─ services/               # NEGOCIO: reglas + construcción de comandos
│     │  ├─ ConnectionService.ts · RosCoreService.ts · LidarService.ts
│     │  ├─ CameraDriverService.ts · CameraService.ts · StreamService.ts
│     │  ├─ ScriptLibraryService.ts · ScriptRunnerService.ts
│     │  ├─ RemoteProcessService.ts · SystemService.ts · RealtimeService.ts
│     │  └─ ros/ RosCommandBuilder.ts · processRegistry.ts
│     ├─ clients/SshClientManager.ts   # INFRAESTRUCTURA: único archivo que importa ssh2
│     ├─ models/                 # DOMINIO: tipos, DTOs, AppError, puerto RemoteShell
│     ├─ middlewares/            # errorHandler · asyncHandler
│     └─ utils/shell.ts          # quoting seguro para bash
└─ client/                       # React + Vite + Tailwind + SCSS
   └─ src/
      ├─ main.tsx · App.tsx · index.css
      ├─ types/                  # contratos de la API (espejo de server/models)
      ├─ services/               # apiClient.ts · limoService.ts · realtimeClient.ts
      ├─ context/                # RealtimeProvider (estado en vivo vía WS)
      ├─ store/calibrationStore.ts   # estado compartido lidar → scripts y visor LiDAR
      ├─ hooks/                  # hooks transversales: useRealtime, useAsyncAction
      ├─ components/             # UI atómica compartida: Card, Button, ProcessRow…
      └─ pages/                  # MÓDULOS (cada uno: index.ts, components/, hooks/, <módulo>.scss)
         ├─ dashboard/   DashboardPage, StartupChecklist · useStartupChecklist
         ├─ connection/  ConnectionPanel, ConnectionForm · useLimoConnection
         ├─ ros-system/  RosSystemPanel, TopicCheck · useRosSystem
         ├─ lidar/       LidarPanel, CalibrationResult · useLidarStatus
         ├─ scripts/     ScriptsPanel, ScriptUploadForm, ScriptListItem, ScriptTelemetryView · useScripts
         ├─ sensors/     SensorsPanel, CameraView, LidarView · useCameraStream, useLidarStream
         ├─ camera/      CameraPanel, CameraSlider, CameraToggle · useCameraControls
         └─ logs/        LogConsolePanel · useLogStream
```

## Flujo de una petición: mover el slider de exposición

1. **`CameraSlider`** (componente puro) emite `onChange(200)`.
2. **`useCameraControls`** pinta el valor al instante (optimista), espera 150 ms sin cambios (debounce) y lo encola. Solo hay una petición en vuelo; si el usuario sigue moviendo, se envía solo el último valor.
3. **`limoService.camera.setControl()`** → **`apiClient.put`** → `PUT /api/camera/controls/exposure {value: 200, device: "/dev/video0"}` (Vite lo redirige a :4180).
4. **`CameraController.setControl`** valida `params` y `body` con zod. No contiene lógica.
5. **`CameraService.setControl`**: comprueba la conexión SSH, lee `v4l2-ctl --list-ctrls-menus`, traduce `exposure` al nombre real (`exposure_absolute` en Ubuntu 20.04), valida el rango contra el `min/max/step` reportado por la cámara y aplica la regla de negocio: si la exposición automática está activa, primero envía `exposure_auto=1` (manual).
6. **`SshClientManager.exec`** abre un canal sobre la sesión `ssh2` existente y ejecuta
   `v4l2-ctl -d /dev/video0 --set-ctrl=exposure_auto=1 && v4l2-ctl -d /dev/video0 --set-ctrl=exposure_absolute=200`.
   Devuelve `stdout/stderr/exitCode` crudos.
7. El servicio relee los controles y devuelve un `CameraSnapshot` → `{ success: true, data }`. El hook lo fusiona sin pisar los sliders que el usuario sigue moviendo. Cualquier error sale por `errorHandler` como `{ success: false, error: { code, message } }`.

## Cómo gestiona los procesos ROS

Cada proceso se lanza **desacoplado del SSH**:
`setsid nohup bash -c '<entorno ROS + roslaunch>' >> ~/.limo_panel/logs/<n>.log &`

- El PID es también el PGID, así que **Detener** manda SIGINT a todo el grupo (apagado limpio de roslaunch; los scripts deberían publicar velocidad cero en `rospy.on_shutdown`). Pasa a SIGTERM y luego SIGKILL si no responde.
- Si se cae el Wi-Fi, los nodos **siguen corriendo**. Al reconectar, el panel los vuelve a detectar.
- Si lanzaste algo a mano desde una terminal, aparece como **"Corriendo (terminal)"** (`pgrep`) y cuenta para las precondiciones, pero el panel no lo detiene.
- Los logs se leen en vivo con un único `tail -F` y se envían por WebSocket a la consola. El backend también interpreta la línea `SEGUIR | rumbo=… | dist=…` para mostrar la telemetría.

### Reglas de negocio aplicadas
| Acción | Requiere |
|---|---|
| LiDAR, cámara | SSH + roscore activo |
| Script Python | roscore (avisa si LiDAR o cámara están apagados) |
| Detener roscore | que no haya nodos dependientes activos |
| Detener LiDAR / cámara | que no haya un script corriendo |

## Notas
- **Visor OpenCV**: por SSH no hay X11. Por defecto los scripts corren sin DISPLAY. Marca "Abrir ventanas OpenCV en la pantalla del robot" para usar `DISPLAY=:0`, que lo abre en el monitor físico del LIMO.
- **Calibración**: misma lógica que tu one-liner del Paso 4, pero descarta lecturas por debajo de `range_min` (los 0.0 inválidos que podían dar un falso mínimo). El offset sugerido se puede añadir con un clic a los argumentos del script.
- **`v4l2-ctl` y la DaBai**: si `astra_camera` toma la cámara RGB con libuvc, `/dev/video0` puede desaparecer mientras el driver corre. En ese caso el panel lo indica.
- El backend solo escucha en `127.0.0.1`: no lo expongas a la red.
