import { AppError } from '../models/AppError';
import type { RemoteShell, RemoteStreamHandle } from '../models/remoteShell';
import type { CameraStreamOptions, LidarFrame } from '../models/stream.types';
import { shQuote, stripAnsi } from '../utils/shell';
import type { RosCoreService } from './RosCoreService';
import type { RosCommandBuilder } from './ros/RosCommandBuilder';

/** Evita que una línea corrupta haga crecer el buffer sin límite. */
const MAX_LINE_BUFFER = 8 * 1024 * 1024;

/**
 * Puente cámara → navegador. Corre en el robot: se suscribe al tópico,
 * reduce resolución/fps, codifica JPEG y lo imprime en base64 (una línea por frame).
 */
const CAMERA_BRIDGE_PY = String.raw`
import os, sys, time, base64
import numpy as np, cv2, rospy
from sensor_msgs.msg import Image

TOPIC = os.environ["LP_TOPIC"]
WIDTH = int(os.environ.get("LP_WIDTH", "480"))
PERIOD = 1.0 / max(0.5, float(os.environ.get("LP_FPS", "8")))
QUALITY = int(os.environ.get("LP_QUALITY", "60"))
state = {"last": 0.0, "frames": 0}

def out(text):
    try:
        sys.stdout.write(text + "\n")
        sys.stdout.flush()
    except Exception:
        os._exit(0)

def to_bgr(msg):
    enc = msg.encoding.lower()
    h, w, step = msg.height, msg.width, msg.step
    buf = np.frombuffer(msg.data, dtype=np.uint8)
    try:
        if enc in ("bgr8", "rgb8"):
            img = buf.reshape(h, step)[:, :w * 3].reshape(h, w, 3)
            return cv2.cvtColor(img, cv2.COLOR_RGB2BGR) if enc == "rgb8" else np.ascontiguousarray(img)
        if enc in ("bgra8", "rgba8"):
            img = buf.reshape(h, step)[:, :w * 4].reshape(h, w, 4)
            return cv2.cvtColor(img, cv2.COLOR_BGRA2BGR if enc == "bgra8" else cv2.COLOR_RGBA2BGR)
        if enc in ("mono8", "8uc1"):
            return cv2.cvtColor(np.ascontiguousarray(buf.reshape(h, step)[:, :w]), cv2.COLOR_GRAY2BGR)
        if enc in ("16uc1", "mono16", "32fc1"):
            dtype = np.float32 if enc == "32fc1" else np.uint16
            depth = np.frombuffer(msg.data, dtype=dtype).reshape(h, step // np.dtype(dtype).itemsize)[:, :w]
            depth = np.nan_to_num(depth.astype(np.float32))
            if enc == "32fc1":
                depth = depth * 1000.0
            norm = np.clip(depth / 4000.0 * 255.0, 0, 255).astype(np.uint8)
            return cv2.applyColorMap(255 - norm, cv2.COLORMAP_JET)
    except ValueError:
        return None
    return None

def callback(msg):
    now = time.time()
    if now - state["last"] < PERIOD:
        return
    state["last"] = now
    img = to_bgr(msg)
    if img is None:
        out("ERR Codificación no soportada: " + msg.encoding)
        return
    h, w = img.shape[:2]
    if w > WIDTH:
        img = cv2.resize(img, (WIDTH, int(h * WIDTH / float(w))), interpolation=cv2.INTER_AREA)
    ok, jpg = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), QUALITY])
    if ok:
        state["frames"] += 1
        out("FRAME " + base64.b64encode(jpg.tobytes()).decode("ascii"))

rospy.init_node("limo_panel_camera_view", anonymous=True, disable_signals=True)
rospy.Subscriber(TOPIC, Image, callback, queue_size=1, buff_size=2 ** 24)
out("READY")
start = time.time()
while not rospy.is_shutdown():
    time.sleep(1.0)
    if state["frames"] == 0 and time.time() - start > 6:
        out("ERR Sin imágenes en " + TOPIC + " (¿driver de cámara activo?)")
        start = time.time()
`;

/** Puente LiDAR → navegador: un barrido reducido en JSON por línea. */
const LIDAR_BRIDGE_PY = String.raw`
import os, sys, time, json, math
import numpy as np, rospy
from sensor_msgs.msg import LaserScan

TOPIC = os.environ.get("LP_TOPIC", "/scan")
PERIOD = 1.0 / max(0.5, float(os.environ.get("LP_HZ", "5")))
MAX_POINTS = int(os.environ.get("LP_POINTS", "360"))
state = {"last": 0.0, "count": 0}

def out(text):
    try:
        sys.stdout.write(text + "\n")
        sys.stdout.flush()
    except Exception:
        os._exit(0)

def callback(m):
    now = time.time()
    if now - state["last"] < PERIOD:
        return
    state["last"] = now
    r = np.array(m.ranges, dtype=np.float32)
    valid = np.isfinite(r) & (r >= max(m.range_min, 0.01)) & (r <= m.range_max)
    r = np.where(valid, r, np.inf)
    step = max(1, int(math.ceil(len(r) / float(MAX_POINTS))))
    pad = (-len(r)) % step
    if pad:
        r = np.concatenate([r, np.full(pad, np.inf, dtype=np.float32)])
    # Mínimo por bloque: no se pierden obstáculos finos al reducir puntos.
    mins = r.reshape(-1, step).min(axis=1)
    ranges = [None if not np.isfinite(v) else round(float(v), 3) for v in mins]
    state["count"] += 1
    out("SCAN " + json.dumps({"a0": m.angle_min, "da": m.angle_increment * step, "rmax": m.range_max, "r": ranges}, separators=(",", ":")))

rospy.init_node("limo_panel_lidar_view", anonymous=True, disable_signals=True)
rospy.Subscriber(TOPIC, LaserScan, callback, queue_size=1)
out("READY")
start = time.time()
while not rospy.is_shutdown():
    time.sleep(1.0)
    if state["count"] == 0 and time.time() - start > 6:
        out("ERR Sin datos en " + TOPIC + " (¿LiDAR activo?)")
        start = time.time()
`;

export interface StreamSubscriber<T> {
  onData: (value: T) => void;
  onStatus: (message: string) => void;
  onEnd: (reason: string) => void;
}

type ParsedLine<T> = { kind: 'data'; value: T } | { kind: 'status'; message: string } | null;

/**
 * Un proceso remoto compartido por todos los navegadores que miran lo mismo.
 * Se abre con el primer suscriptor y se cierra (SIGHUP vía pty) con el último.
 */
class SharedRemoteStream<T> {
  private readonly subscribers = new Set<StreamSubscriber<T>>();
  private handle: RemoteStreamHandle | null = null;
  private buffer = '';
  private ended = false;
  private lastStatus: string | null = null;

  constructor(
    private readonly open: (onChunk: (chunk: string) => void, onClose: () => void) => Promise<RemoteStreamHandle>,
    private readonly parse: (line: string) => ParsedLine<T>,
    private readonly onDispose: () => void,
  ) {}

  start(): void {
    // Promise.resolve().then: un throw síncrono (p. ej. SSH caído) también acaba en .catch.
    Promise.resolve()
      .then(() =>
        this.open(
          (chunk) => this.handleChunk(chunk),
          () => this.end('El stream remoto se cerró.'),
        ),
      )
      .then((handle) => {
        if (this.ended) handle.close();
        else this.handle = handle;
      })
      .catch((error: unknown) => this.end(error instanceof Error ? error.message : String(error)));
  }

  add(subscriber: StreamSubscriber<T>): () => void {
    this.subscribers.add(subscriber);
    if (this.lastStatus) subscriber.onStatus(this.lastStatus);
    return () => {
      this.subscribers.delete(subscriber);
      if (this.subscribers.size === 0) this.end(null);
    };
  }

  isEnded(): boolean {
    return this.ended;
  }

  private handleChunk(chunk: string): void {
    this.buffer += chunk;
    if (this.buffer.length > MAX_LINE_BUFFER) this.buffer = '';
    const lines = this.buffer.split('\n');
    this.buffer = lines.pop() ?? '';
    for (const raw of lines) {
      const parsed = this.parse(stripAnsi(raw).trim());
      if (!parsed) continue;
      if (parsed.kind === 'data') {
        this.lastStatus = null;
        for (const subscriber of this.subscribers) subscriber.onData(parsed.value);
      } else {
        this.lastStatus = parsed.message;
        for (const subscriber of this.subscribers) subscriber.onStatus(parsed.message);
      }
    }
  }

  private end(reason: string | null): void {
    if (this.ended) return;
    this.ended = true;
    this.handle?.close();
    this.handle = null;
    this.onDispose();
    if (reason !== null) {
      for (const subscriber of this.subscribers) subscriber.onEnd(reason);
    }
    this.subscribers.clear();
  }
}

/** Caso de uso: ver cámara y LiDAR en el panel (no solo en la pantalla del robot). */
export class StreamService {
  private readonly cameras = new Map<string, SharedRemoteStream<Buffer>>();
  private lidar: SharedRemoteStream<LidarFrame> | null = null;

  constructor(
    private readonly rosCore: RosCoreService,
    private readonly shell: RemoteShell,
    private readonly ros: RosCommandBuilder,
  ) {}

  /** Comprobación previa (SSH + roscore) para responder un error JSON antes de abrir el stream. */
  async assertReady(): Promise<void> {
    await this.rosCore.assertMasterAvailable();
  }

  async listImageTopics(): Promise<string[]> {
    await this.rosCore.assertMasterAvailable();
    const { stdout, exitCode, stderr } = await this.shell.exec(
      this.ros.withEnvironment('timeout 10 rostopic find sensor_msgs/Image'),
      { timeoutMs: 15000 },
    );
    if (exitCode !== 0 && stdout.trim().length === 0) {
      throw AppError.remoteCommandFailed('No se pudieron listar los tópicos de imagen.', { stderr });
    }
    return stdout
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => /^\/[\w/]+$/.test(line))
      .sort((a, b) => topicRank(a) - topicRank(b) || a.localeCompare(b));
  }

  subscribeCamera(options: CameraStreamOptions, subscriber: StreamSubscriber<Buffer>): () => void {
    const key = `${options.topic}|${options.width}|${options.fps}|${options.quality}`;
    let stream = this.cameras.get(key);
    if (!stream || stream.isEnded()) {
      const env = [
        `export LP_TOPIC=${shQuote(options.topic)}`,
        `export LP_WIDTH=${options.width}`,
        `export LP_FPS=${options.fps}`,
        `export LP_QUALITY=${options.quality}`,
      ].join('\n');
      const created = new SharedRemoteStream<Buffer>(
        (onChunk, onClose) => this.openPython(env, CAMERA_BRIDGE_PY, onChunk, onClose),
        (line) => {
          if (line.startsWith('FRAME ')) return { kind: 'data', value: Buffer.from(line.slice(6), 'base64') };
          if (line.startsWith('ERR ')) return { kind: 'status', message: line.slice(4) };
          return null;
        },
        () => {
          if (this.cameras.get(key) === created) this.cameras.delete(key);
        },
      );
      this.cameras.set(key, created);
      created.start();
      stream = created;
    }
    return stream.add(subscriber);
  }

  subscribeLidar(subscriber: StreamSubscriber<LidarFrame>): () => void {
    if (!this.lidar || this.lidar.isEnded()) {
      const created = new SharedRemoteStream<LidarFrame>(
        (onChunk, onClose) => this.openPython('export LP_TOPIC=/scan', LIDAR_BRIDGE_PY, onChunk, onClose),
        (line) => {
          if (line.startsWith('SCAN ')) {
            const frame = parseLidarLine(line.slice(5));
            return frame ? { kind: 'data', value: frame } : null;
          }
          if (line.startsWith('ERR ')) return { kind: 'status', message: line.slice(4) };
          return null;
        },
        () => {
          if (this.lidar === created) this.lidar = null;
        },
      );
      this.lidar = created;
      created.start();
    }
    return this.lidar.add(subscriber);
  }

  private openPython(
    env: string,
    code: string,
    onChunk: (chunk: string) => void,
    onClose: () => void,
  ): Promise<RemoteStreamHandle> {
    // exec → python es el proceso del pty: al cerrar el canal recibe SIGHUP y termina.
    const script = this.ros.withEnvironment(`${env}\nexec python3 -u - <<'LIMO_PANEL_PY'\n${code}\nLIMO_PANEL_PY`);
    return this.shell.stream(script, { onData: onChunk, onClose });
  }
}

const IMAGE_TOPIC_PREFERENCE = ['/camera/color/image_raw', '/camera/rgb/image_raw'];

const topicRank = (topic: string): number => {
  const index = IMAGE_TOPIC_PREFERENCE.indexOf(topic);
  if (index !== -1) return index;
  if (topic.includes('debug')) return IMAGE_TOPIC_PREFERENCE.length;
  if (topic.includes('depth')) return IMAGE_TOPIC_PREFERENCE.length + 2;
  return IMAGE_TOPIC_PREFERENCE.length + 1;
};

const parseLidarLine = (json: string): LidarFrame | null => {
  try {
    const raw = JSON.parse(json) as { a0?: unknown; da?: unknown; rmax?: unknown; r?: unknown };
    if (typeof raw.a0 !== 'number' || typeof raw.da !== 'number' || !Array.isArray(raw.r)) return null;
    return {
      angleMin: raw.a0,
      angleIncrement: raw.da,
      rangeMax: typeof raw.rmax === 'number' ? raw.rmax : 12,
      ranges: raw.r.map((value) => (typeof value === 'number' ? value : null)),
      receivedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
};
