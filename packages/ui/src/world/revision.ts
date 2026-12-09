export const FIRST_LETTER = "A";

export function revisionOf(letter: string, build: string | undefined): string {
  return build === undefined ? letter : `${letter} · ${build}`;
}
