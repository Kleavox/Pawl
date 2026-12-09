export function domainOf(issuer: string): string {
  const rest = issuer.replace(/^[a-z]+:\/\//i, "");
  const host = /^(?:\[[^\]]*\]|[^:/]*)/.exec(rest)?.[0] ?? "";
  const labels = host.split(".");
  if (host.startsWith("[") || labels.every((label) => /^\d+$/.test(label))) {
    return host;
  }
  return labels.length > 2 ? labels.slice(1).join(".") : host;
}
