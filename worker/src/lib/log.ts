export function logFailure(tag: string, cause: unknown): void {
  console.error(tag, cause instanceof Error ? cause.name : "unknown");
}
