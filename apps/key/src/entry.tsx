import "@pawl/ui/theme.css";
import { greetConsole } from "@pawl/ui";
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
  issuer: PASS.issuer,
  letter: readLetter(),
  build: PASS.build,
});
