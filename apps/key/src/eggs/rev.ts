import { FIRST_LETTER, revisionOf as spell } from "@pawl/ui";

import { PASS } from "../site";

const KEY = "pawl.rev";

export function readLetter(): string {
  try {
    const stored = localStorage.getItem(KEY);
    return stored !== null && /^[A-Z]{1,3}$/u.test(stored)
      ? stored
      : FIRST_LETTER;
  } catch {
    return FIRST_LETTER;
  }
}

export function successor(letter: string): string {
  const letters = [...letter];
  for (let at = letters.length - 1; at >= 0; at -= 1) {
    if (letters[at] !== "Z") {
      letters[at] = String.fromCharCode(letters[at]!.charCodeAt(0) + 1);
      return letters.join("");
    }
    letters[at] = "A";
  }
  return `A${letters.join("")}`;
}

export function keepLetter(letter: string): void {
  try {
    localStorage.setItem(KEY, letter);
  } catch {
    return;
  }
}

export const revisionOf = (letter: string): string => spell(letter, PASS.build);
