const STILL_HERE_MS = 3000;

let departing = false;

export function departTo(url: string, hold = 0): void {
  if (departing) return;
  departing = true;
  setTimeout(() => {
    departing = false;
  }, STILL_HERE_MS);
  const href = new URL(url, window.location.href).href;
  setTimeout(() => window.location.assign(href), hold);
}
