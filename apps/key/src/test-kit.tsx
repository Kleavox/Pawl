import type { Identity } from "@pawl/protocol";
import { render, type RenderResult } from "@testing-library/react";

import type { PassState } from "./flow";
import { KeyPage } from "./KeyPage";
import type { OAuthProviders } from "./types";

export function renderPass(
  initial: Partial<PassState>,
  options: {
    user?: Identity | null;
    providers?: OAuthProviders;
    path?: string;
  } = {},
): RenderResult {
  return render(
    <KeyPage
      siteName="Fixture"
      path={options.path}
      initial={initial}
      user={options.user ?? null}
      providers={options.providers ?? { google: false, github: false }}
    />,
  );
}
