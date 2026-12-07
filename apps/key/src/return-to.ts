const OURS = /^\/(oauth|key)\//;

export function safeReturnTo(
  value: string | null,
  here: { origin: string },
): string | null {
  if (!value) return null;
  try {
    const url = new URL(value, here.origin);
    return url.origin === here.origin && OURS.test(url.pathname)
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}
