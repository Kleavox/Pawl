import "@pawl/ui/theme.css";
import { greetConsole, PASS_ORIGIN } from "@pawl/ui";
import { hydrateRoot } from "react-dom/client";

import { readLetter } from "./eggs/rev";
import { KeyPage } from "./KeyPage";
import { PASS } from "./site";
import { allowTurnstileScript } from "./trusted-types";

allowTurnstileScript();
hydrateRoot(
  document.getElementById("root")!,
  <KeyPage siteName={PASS.siteName} />,
);
greetConsole({
  issuer: PASS_ORIGIN,
  letter: readLetter(),
  build: PASS.build,
});
