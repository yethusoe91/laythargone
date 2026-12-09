export const NEAR_FULL = 15;
export const NEAR_SILENT = 80;

export function nearGain(distance: number): number {
  if (distance <= NEAR_FULL) return 1;
  if (distance >= NEAR_SILENT) return 0;
  return 1 - (distance - NEAR_FULL) / (NEAR_SILENT - NEAR_FULL);
}

export function shouldInitiate(me: string, other: string): boolean {
  return me < other;
}
