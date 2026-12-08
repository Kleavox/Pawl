export function join(
  ...names: readonly (string | false | undefined)[]
): string {
  return names.filter(Boolean).join(" ");
}

export const FOCUS =
  "focus-visible:shadow-none focus-visible:outline-2 focus-visible:outline-offset-2";
