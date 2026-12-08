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

const ADDRESS = /^[^\s@]+@[^\s@]+$/u;
const LONGEST_ADDRESS = 254;

function hintIn(params: URLSearchParams): string | null {
  const hint = params.get("login_hint")?.trim() ?? "";
  return hint.length <= LONGEST_ADDRESS && ADDRESS.test(hint) ? hint : null;
}

export function loginHintOf(
  search: string,
  returnTo: string | null,
): string | null {
  if (returnTo !== null) {
    try {
      const hinted = hintIn(new URL(returnTo).searchParams);
      if (hinted !== null) return hinted;
    } catch {
      return hintIn(new URLSearchParams(search));
    }
  }
  return hintIn(new URLSearchParams(search));
}
