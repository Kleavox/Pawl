import { RIDE, YIELD } from "./cam";
import { NOSE_CLEAR, TABLE_STEP, WHEEL } from "./geometry";

const PITCH = 360 / WHEEL.teeth;

function lookUp(table: readonly number[], at: number): number {
  const index = Math.min(table.length - 1, Math.max(0, at / TABLE_STEP));
  const low = Math.floor(index);
  const below = table[low]!;
  const above = table[Math.min(table.length - 1, low + 1)]!;
  return below + (above - below) * (index - low);
}

export function rideAt(at: number): number {
  if (at <= 0) return 0;
  return at >= PITCH ? NOSE_CLEAR : lookUp(RIDE, at);
}

export function yieldAt(lift: number): number {
  return lift <= 0 || lift >= NOSE_CLEAR ? 0 : lookUp(YIELD, lift);
}

const DROP = Math.max(...YIELD);

export function dropAt(): number {
  return DROP;
}
