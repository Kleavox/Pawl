import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Field } from "./panel";

describe("the key's Field", () => {
  it("takes no disabled prop, since a control that cannot be reached cannot say why", () => {
    render(
      <Field
        id="email"
        label="Email"
        // @ts-expect-error
        disabled
        defaultValue=""
      />,
    );
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
  });
});
