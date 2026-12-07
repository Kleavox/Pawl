export function deviceLabel(userAgent: string | null): string | null {
  if (!userAgent) return null;
  const browser = userAgent.includes("Edg")
    ? "Edge"
    : userAgent.includes("OPR/")
      ? "Opera"
      : userAgent.includes("Firefox/") || userAgent.includes("FxiOS/")
        ? "Firefox"
        : userAgent.includes("Chrome/") || userAgent.includes("CriOS/")
          ? "Chrome"
          : userAgent.includes("Safari/")
            ? "Safari"
            : "Browser";
  const os = userAgent.includes("Windows")
    ? "Windows"
    : userAgent.includes("iPhone") || userAgent.includes("iPad")
      ? "iOS"
      : userAgent.includes("Mac OS")
        ? "macOS"
        : userAgent.includes("Android")
          ? "Android"
          : userAgent.includes("Linux")
            ? "Linux"
            : "";
  return os ? `${browser} on ${os}` : browser;
}

export function placeLabel(
  cf: Pick<IncomingRequestCfProperties, "city" | "country"> | undefined,
): string | null {
  const parts = [cf?.city, cf?.country].filter(
    (part): part is string => typeof part === "string" && part !== "",
  );
  return parts.length > 0 ? parts.join(", ") : null;
}
