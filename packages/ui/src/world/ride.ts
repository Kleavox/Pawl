import { RIDE, YIELD } from "./cam";
import { PAWL_SPAN, SPRING_SPAN } from "./edge";
import {
  EDGE_TABLE,
  NOSE_CLEAR,
  type Plate,
  TABLE_STEP,
  WHEEL,
} from "./geometry";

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

const SPANS: Record<Plate, readonly (readonly [number, number])[]> = {
  pawl: PAWL_SPAN,
  spring: SPRING_SPAN,
};

export function spanAt(
  plate: Plate,
  lift: number,
): { top: number; bottom: number } {
  const table = SPANS[plate];
  const index = Math.min(
    table.length - 1,
    Math.max(0, (lift - EDGE_TABLE.from) / EDGE_TABLE.step),
  );
  const low = Math.floor(index);
  const [top, bottom] = table[low]!;
  const [nextTop, nextBottom] = table[Math.min(table.length - 1, low + 1)]!;
  const part = index - low;
  return {
    top: top + (nextTop - top) * part,
    bottom: bottom + (nextBottom - bottom) * part,
  };
}

export interface Slide {
  ratio: number;
  phase: number;
  plate: Plate | null;
  edge: "top" | "bottom" | null;
}

const sine = (degrees: number): number => Math.sin((degrees * Math.PI) / 180);

export function slideMoves(slide: Slide, degrees: number): number[] {
  if (slide.plate === null) return [slide.ratio * sine(degrees + slide.phase)];
  const now = spanAt(slide.plate, degrees);
  const rest = spanAt(slide.plate, 0);
  const top = now.top - rest.top;
  const bottom = now.bottom - rest.bottom;
  if (slide.edge === "top") return [top];
  if (slide.edge === "bottom") return [bottom];
  return [top, bottom];
}

export function slideTransform(
  slide: Slide,
  degrees: number,
  under?: number,
): string {
  if (slide.plate === null || slide.edge !== null) {
    const [to] = slideMoves(slide, (under ?? 0) + degrees);
    const [from] = under === undefined ? [0] : slideMoves(slide, under);
    return `translateY(${to! - from!}px)`;
  }
  const base = under ?? 0;
  const was = spanAt(slide.plate, base);
  const now = spanAt(slide.plate, base + degrees);
  const rest = spanAt(slide.plate, 0);
  const tall = (span: { top: number; bottom: number }): number =>
    span.bottom - span.top;
  return `translateY(${((now.top - was.top) * tall(rest)) / tall(was)}px) scaleY(${tall(now) / tall(was)})`;
}
