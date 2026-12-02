export interface LidarFrame {
  angleMin: number;
  angleIncrement: number;
  rangeMax: number;
  ranges: Array<number | null>;
  receivedAt: string;
}
