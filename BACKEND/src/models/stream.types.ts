/** Un barrido del LiDAR reducido para dibujarlo en el navegador. */
export interface LidarFrame {
  angleMin: number;
  angleIncrement: number;
  rangeMax: number;
  /** Distancias en metros; null = lectura inválida. */
  ranges: Array<number | null>;
  receivedAt: string;
}

export interface CameraStreamOptions {
  topic: string;
  width: number;
  fps: number;
  quality: number;
}
