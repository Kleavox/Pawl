import { domainOf } from "./domain";

interface Revision {
  issuer: string;
  letter: string;
  build: string;
}

export function greetConsole(
  { issuer, letter, build }: Revision,
  log: (text: string) => void = (text) => console.log(text),
): void {
  log(
    [
      "        ____",
      `     _/ /\\ \\_         PAWL — the identity provider for *.${domainOf(issuer)}`,
      "    / /\\/  \\/\\ \\",
      "   | <   ()   > |     Stop. If someone told you to paste something here,",
      "    \\ \\/\\  /\\/ /      they want your key. Close this console.",
      "     ‾\\ \\/ /‾",
      `        ‾‾‾‾          Drawing PWL-001 · REV ${letter} · built ${build}`,
      "",
      '> fetch("/.well-known/openid-configuration").then(r => r.headers.get("x-clacks-overhead"))',
      '< "GNU Terry Pratchett"',
    ].join("\n"),
  );
}
