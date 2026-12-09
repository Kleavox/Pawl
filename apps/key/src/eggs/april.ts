export const NOT_TO_SCALE = "NTS";

export function isAprilFirst(now: Date = new Date()): boolean {
  return now.getMonth() === 3 && now.getDate() === 1;
}
