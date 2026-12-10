import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { useState, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { World } from "../world/World";
import { Banner } from "./Banner";
import { Button, ButtonLink, type ButtonKind } from "./Button";
import { CoffeeRing } from "./CoffeeRing";
import { CommandLine } from "./CommandLine";
import { CooldownDial } from "./CooldownDial";
import { Field } from "./Field";
import { FocusMarks } from "./FocusMarks";
import { HubPlate } from "./HubPlate";
import { ListRow } from "./ListRow";
import { LockoutTag } from "./LockoutTag";
import { OtpCells } from "./OtpCells";
import { Rack } from "./Rack";
import { Released } from "./Released";
import { RevisionCloud } from "./RevisionCloud";
import { SafetyPin } from "./SafetyPin";
import { Stamp, type StampKind } from "./Stamp";
import { StickyNote } from "./StickyNote";
import { Tabs } from "./Tabs";

const tokens = (node: Element): string[] => [...node.classList];

const cliPackage = createRequire(import.meta.url).resolve(
  "@tailwindcss/cli/package.json",
);
const cli = resolve(
  dirname(cliPackage),
  (
    JSON.parse(readFileSync(cliPackage, "utf8")) as {
      bin: { tailwindcss: string };
    }
  ).bin.tailwindcss,
);

describe("Button", () => {
  const SETS: Record<ButtonKind, string[]> = {
    primary: ["bg-ink-strong", "text-paper-raised", "border-0", "px-[22px]"],
    secondary: [
      "bg-transparent",
      "text-ink-strong",
      "border-[1.5px]",
      "border-rule-strong",
      "px-[22px]",
    ],
    signal: ["bg-signal-base", "text-ink-strong", "border-0", "px-[22px]"],
    ghost: [
      "bg-transparent",
      "text-ink-strong",
      "border-0",
      "pl-0",
      "pr-[3px]",
    ],
    danger: ["bg-state-danger", "text-paper-raised", "border-0", "px-[22px]"],
  };

  it.each(Object.entries(SETS) as [ButtonKind, string[]][])(
    "renders the %s class set",
    (kind, expected) => {
      render(<Button kind={kind}>Continue</Button>);
      const button = screen.getByRole("button", { name: /Continue/ });
      expect(button).toHaveAttribute("data-kind", kind);
      for (const name of expected) expect(tokens(button)).toContain(name);
      expect(tokens(button)).toContain("type-button");
      expect(tokens(button)).toContain("py-[15px]");
      expect(tokens(button)).toContain("gap-[12px]");
    },
  );

  it("gives secondary no fill, signal no stroke and ghost no side padding", () => {
    const of = (kind: ButtonKind): string[] => {
      const { unmount } = render(<Button kind={kind}>x</Button>);
      const list = tokens(screen.getByRole("button"));
      unmount();
      return list;
    };
    expect(of("secondary")).not.toContain("bg-paper-raised");
    expect(of("signal").some((name) => name.startsWith("border-["))).toBe(
      false,
    );
    expect(of("signal")).not.toContain("border-rule-strong");
    expect(of("ghost").some((name) => /^px-\[/.test(name))).toBe(false);
  });

  it("leaves a ghost button room on the right for the arrow's 3 px nudge", () => {
    render(<Button kind="ghost">Not you? Switch</Button>);
    const button = screen.getByRole("button");
    const arrow = button.querySelector("[aria-hidden='true']")!;
    expect(tokens(arrow)).toContain("group-hover:translate-x-[3px]");
    expect(tokens(button)).toContain("pr-[3px]");
  });

  it("keeps a caller's class and extra props", () => {
    render(
      <Button kind="primary" className="mt-[8px]" aria-label="Go now" id="go">
        Go
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Go now" });
    expect(tokens(button)).toContain("mt-[8px]");
    expect(tokens(button)).toContain("bg-ink-strong");
    expect(button).toHaveAttribute("id", "go");
  });

  it("keeps orange for the signal kind and red for the danger kind alone", () => {
    const kinds = Object.keys(SETS) as ButtonKind[];
    const classes = kinds.map((kind) => {
      const { container, unmount } = render(<Button kind={kind}>x</Button>);
      const list = tokens(container.querySelector("button")!);
      unmount();
      return [kind, list] as const;
    });
    for (const [kind, list] of classes) {
      const fills = list.filter((name) => name.startsWith("bg-"));
      expect(fills.includes("bg-signal-base"), kind).toBe(kind === "signal");
      expect(
        list.some((name) => /^(bg|border|text)-state-danger/.test(name)),
        kind,
      ).toBe(kind === "danger");
    }
  });

  it("sizes full or to its content", () => {
    const { rerender } = render(<Button kind="primary">Go</Button>);
    expect(tokens(screen.getByRole("button"))).toContain("inline-flex");
    expect(tokens(screen.getByRole("button"))).not.toContain("w-full");
    rerender(
      <Button kind="primary" full>
        Go
      </Button>,
    );
    expect(tokens(screen.getByRole("button"))).toContain("flex");
    expect(tokens(screen.getByRole("button"))).toContain("w-full");
  });

  it("draws a decorative arrow, and none on a back label", () => {
    const { rerender } = render(<Button kind="secondary">Send code</Button>);
    const arrow = screen.getByRole("button").querySelector("[aria-hidden]")!;
    expect(arrow).toHaveTextContent("→");
    expect(arrow).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByRole("button")).toHaveAccessibleName("Send code");
    rerender(<Button kind="ghost">‹ Ways in</Button>);
    expect(
      screen.getByRole("button").querySelector("[aria-hidden]"),
    ).toBeNull();
    rerender(
      <Button kind="ghost" arrow>
        ‹ Ways in
      </Button>,
    );
    expect(
      screen.getByRole("button").querySelector("[aria-hidden]"),
    ).not.toBeNull();
  });

  it("calls its handler when active", async () => {
    const onClick = vi.fn();
    render(
      <Button kind="primary" onClick={onClick}>
        Go
      </Button>,
    );
    await userEvent.setup().click(screen.getByRole("button"));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("is aria-disabled when inactive, never disabled, and still presses", async () => {
    const onClick = vi.fn();
    render(
      <Button kind="danger" inactive onClick={onClick}>
        Delete for good
      </Button>,
    );
    const button = screen.getByRole("button");
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).not.toHaveAttribute("disabled");
    expect(tokens(button)).toContain("active:translate-y-[1px]");
    await userEvent.setup().click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("says why on press and not before", async () => {
    const onClick = vi.fn();
    render(
      <Button
        kind="secondary"
        inactive
        why="It is your last way to sign in."
        onClick={onClick}
      >
        Remove
      </Button>,
    );
    const status = screen.getByRole("status");
    expect(status).toBeEmptyDOMElement();
    expect(tokens(status)).not.toContain("empty:hidden");
    expect(tokens(status)).not.toContain("border");
    await userEvent.setup().click(screen.getByRole("button"));
    expect(onClick).not.toHaveBeenCalled();
    expect(status).toHaveTextContent("It is your last way to sign in.");
    expect(tokens(status)).toContain("border");
    expect(tokens(status)).toContain("bg-paper-raised");
  });

  it("clears the reason when a press begins and says it again when the press ends", () => {
    render(
      <Button kind="secondary" inactive why="Name must match.">
        Delete
      </Button>,
    );
    const button = screen.getByRole("button");
    const status = screen.getByRole("status");
    fireEvent.pointerDown(button);
    fireEvent.click(button);
    expect(status).toHaveTextContent("Name must match.");
    fireEvent.pointerDown(button);
    expect(status).toBeEmptyDOMElement();
    expect(tokens(status)).not.toContain("border");
    fireEvent.click(button);
    expect(status).toHaveTextContent("Name must match.");
    fireEvent.blur(button);
    expect(status).toBeEmptyDOMElement();
  });

  it("goes quiet when the button becomes active", () => {
    const { rerender } = render(
      <Button kind="secondary" inactive why="Not yet.">
        Go
      </Button>,
    );
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByRole("status")).toHaveTextContent("Not yet.");
    rerender(
      <Button kind="secondary" why="Not yet.">
        Go
      </Button>,
    );
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("says nothing when it is active, even with a reason", async () => {
    const onClick = vi.fn();
    render(
      <Button kind="primary" why="Not now." onClick={onClick}>
        Go
      </Button>,
    );
    await userEvent.setup().click(screen.getByRole("button"));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("cancels the submit of an inactive submit button", async () => {
    const onSubmit = vi.fn((event: { preventDefault(): void }) =>
      event.preventDefault(),
    );
    const { rerender } = render(
      <form onSubmit={onSubmit}>
        <Button kind="primary" type="submit" inactive>
          Send
        </Button>
      </form>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button"));
    expect(onSubmit).not.toHaveBeenCalled();
    rerender(
      <form onSubmit={onSubmit}>
        <Button kind="primary" type="submit">
          Send
        </Button>
      </form>,
    );
    await user.click(screen.getByRole("button"));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

describe("FocusMarks", () => {
  function marks(): Element {
    return document.querySelector("[data-part='focus']")!;
  }

  it("is hidden by default, four orange corners 9 units out, and catches no pointer", () => {
    render(
      <FocusMarks>
        <input aria-label="x" />
      </FocusMarks>,
    );
    expect(marks()).toHaveAttribute("aria-hidden", "true");
    expect(tokens(marks())).toContain("opacity-0");
    expect(tokens(marks())).toContain("pointer-events-none");
    expect(tokens(marks())).toContain("inset-[-9px]");
    expect(marks().children).toHaveLength(4);
    for (const corner of marks().children) {
      expect(tokens(corner)).toContain("border-signal-base");
    }
  });

  it("needs no script: no state, no handlers, the frame is a plain group", async () => {
    render(
      <FocusMarks>
        <button type="button">first</button>
        <button type="button">second</button>
      </FocusMarks>,
    );
    const frame = document.querySelector("[data-part='focus-frame']")!;
    expect(tokens(frame)).toContain("group/marks");
    const before = frame.outerHTML;
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "first" }));
    await user.tab();
    expect(frame.outerHTML).toBe(before);
    expect(marks()).not.toHaveAttribute("data-shown");
  });

  it("shows only when something inside matches :focus-visible, per the stylesheet it compiles to", () => {
    render(
      <FocusMarks>
        <input aria-label="x" />
      </FocusMarks>,
    );
    const shown = tokens(marks()).find((name) => name.includes("opacity-100"))!;
    expect(shown).toBe("group-has-[:focus-visible]/marks:opacity-100");
    const css = execFileSync(process.execPath, [cli, "-i", "-", "--minify"], {
      cwd: resolve(process.cwd(), "src"),
      input: `@import "tailwindcss/utilities.css" layer(utilities) source(none);\n@source inline("${shown}");`,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "ignore"],
    });
    expect(css).toContain(":has(:focus-visible)");
    expect(css).not.toMatch(/:has\(:focus\)/);
    expect(css).not.toContain(":hover");
    expect(css).toContain("opacity:1");
  }, 60_000);
});

describe("Field", () => {
  it("takes no disabled prop, since a control that cannot be reached cannot say why", () => {
    render(
      <Field
        label="EMAIL"
        // @ts-expect-error
        disabled
        defaultValue=""
      />,
    );
    expect(screen.getByLabelText("EMAIL")).toBeInTheDocument();
  });

  it("sets the label in type-label and the hint in type-body-s", () => {
    render(
      <Field
        state="default"
        label="EMAIL"
        hint="We send six digits."
        defaultValue=""
      />,
    );
    const input = screen.getByLabelText("EMAIL");
    expect(tokens(screen.getByText("EMAIL"))).toContain("type-label");
    expect(tokens(screen.getByText("EMAIL"))).toContain("text-ink-body");
    const hint = screen.getByText("We send six digits.");
    expect(tokens(hint)).toContain("type-body-s");
    expect(hint).toHaveAttribute("aria-live", "polite");
    expect(input).toHaveAccessibleDescription("We send six digits.");
    expect(input).not.toHaveAttribute("aria-invalid");
  });

  it("keeps one live hint area and puts the error text in it", () => {
    const { rerender } = render(
      <Field
        state="filled"
        label="EMAIL"
        hint="Fine."
        error="That address is not valid."
        defaultValue="x"
      />,
    );
    const live = document.querySelector("[aria-live='polite']")!;
    expect(live).toHaveTextContent("Fine.");
    rerender(
      <Field
        state="error"
        label="EMAIL"
        hint="Fine."
        error="That address is not valid."
        defaultValue="x"
      />,
    );
    expect(document.querySelector("[aria-live='polite']")).toBe(live);
    expect(live).toHaveTextContent("That address is not valid.");
    expect(screen.getByLabelText("EMAIL")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(tokens(live)).toContain("text-state-danger");
  });

  it("changes its box with its state, red only for an error", () => {
    const outcome = (state: "default" | "focus" | "filled" | "error") => {
      const { unmount } = render(
        <Field state={state} label="L" defaultValue="" />,
      );
      const list = tokens(screen.getByLabelText("L"));
      unmount();
      return list;
    };
    expect(outcome("default")).toContain("border-rule-strong");
    expect(outcome("default")).toContain("border-[1.25px]");
    expect(outcome("focus")).toContain("border-signal-base");
    expect(outcome("focus")).toContain("border-[2px]");
    expect(outcome("filled")).toContain("border-rule-strong");
    expect(outcome("error")).toContain("border-state-danger");
    expect(outcome("error")).toContain("border-[2px]");
    for (const state of ["default", "focus", "filled"] as const) {
      expect(outcome(state).join(" ")).not.toContain("state-danger");
    }
  });

  it("draws every state on paper-raised, 54 tall with 16 at the sides", () => {
    for (const state of ["default", "focus", "filled", "error"] as const) {
      const { unmount } = render(
        <Field state={state} label="L" defaultValue="" />,
      );
      const box = tokens(screen.getByLabelText("L"));
      expect(box, state).toContain("bg-paper-raised");
      expect(box, state).toContain("h-[54px]");
      expect(box, state).toContain("px-[16px]");
      unmount();
    }
  });

  it("keeps a caller's description and invalid flag next to its own hint", () => {
    render(
      <Field
        state="default"
        label="L"
        hint="Own hint."
        aria-describedby="elsewhere"
        aria-invalid
        defaultValue=""
      />,
    );
    const input = screen.getByLabelText("L");
    expect(input.getAttribute("aria-describedby")).toMatch(
      /^elsewhere \S+-hint$/,
    );
    expect(input).toHaveAttribute("aria-invalid", "true");
  });

  it("wraps the box in crop marks", () => {
    render(<Field state="focus" label="L" defaultValue="" />);
    expect(
      screen
        .getByLabelText("L")
        .parentElement!.querySelector("[data-part=focus]"),
    ).not.toBeNull();
  });
});

describe("OtpCells", () => {
  function Harness(props: {
    initial?: string;
    error?: boolean;
    onPaste?: (value: string) => void;
  }): ReactNode {
    const [value, setValue] = useState(props.initial ?? "");
    return (
      <>
        <OtpCells
          value={value}
          onChange={setValue}
          onPaste={props.onPaste}
          error={props.error}
        />
        <input aria-label="elsewhere" />
      </>
    );
  }

  const cells = (): HTMLInputElement[] => [
    ...document.querySelectorAll<HTMLInputElement>("[data-part='cell']"),
  ];
  const digits = (): string =>
    cells()
      .map((cell) => cell.value)
      .join("");

  it("is six numeric cells in one one-time-code group", () => {
    render(<Harness />);
    const group = screen.getByRole("group", { name: "Six-digit code" });
    expect(cells()).toHaveLength(6);
    for (const cell of cells()) {
      expect(group).toContainElement(cell);
      expect(cell).toHaveAttribute("inputmode", "numeric");
      expect(cell).toHaveAttribute("autocomplete", "one-time-code");
    }
  });

  it("hands a paste to onPaste, and everything typed to onChange", async () => {
    const pasted = vi.fn();
    render(<Harness onPaste={pasted} />);
    await userEvent.click(cells()[0]!);
    await userEvent.paste("12a3456");
    expect(pasted).toHaveBeenCalledExactlyOnceWith("123456");
    expect(digits()).toBe("");
    await userEvent.type(cells()[0]!, "7");
    expect(digits()).toBe("7");
    expect(pasted).toHaveBeenCalledOnce();
  });

  it("treats a paste as a change when it is given no onPaste", async () => {
    render(<Harness />);
    await userEvent.click(cells()[0]!);
    await userEvent.paste("123456");
    expect(digits()).toBe("123456");
  });

  it("shows a faint dot in an empty cell and the digit in a filled one", () => {
    render(<Harness initial="4" />);
    for (const cell of cells()) {
      expect(cell).toHaveAttribute("placeholder", "·");
      expect(tokens(cell)).toContain("placeholder:text-rule-faint");
    }
    expect(cells()[0]).toHaveValue("4");
    expect(tokens(cells()[0]!)).toContain("border-rule-strong");
    expect(tokens(cells()[1]!)).toContain("border-rule-faint");
    expect(tokens(cells()[1]!)).toContain("focus:border-signal-base");
    expect(tokens(cells()[1]!)).toContain("focus:border-[2px]");
  });

  it("is 56 by 72 on a desktop and 48 by 62 on a phone", () => {
    render(<Harness />);
    for (const cell of cells()) {
      for (const name of [
        "w-[56px]",
        "h-[72px]",
        "max-[700px]:w-[48px]",
        "max-[700px]:h-[62px]",
        "type-numeral",
      ]) {
        expect(tokens(cell)).toContain(name);
      }
    }
  });

  it("fills the six cells from a paste into any cell and ignores non-digits", async () => {
    render(<Harness />);
    const user = userEvent.setup();
    await user.click(cells()[2]!);
    await user.paste("41-92 07x");
    expect(digits()).toBe("419207");
    expect(cells()[5]).toHaveFocus();
  });

  it("fills from a paste anywhere on the page", () => {
    render(<Harness />);
    fireEvent.paste(document.body, {
      clipboardData: { getData: () => "1 2 3 4 5 6 7 8" },
    });
    expect(digits()).toBe("123456");
  });

  it("fills a short paste from the left and leaves the rest empty", () => {
    render(<Harness />);
    fireEvent.paste(document.body, { clipboardData: { getData: () => "42" } });
    expect(digits()).toBe("42");
  });

  it("changes nothing for a paste with no digit", () => {
    render(<Harness initial="12" />);
    const notCancelled = fireEvent.paste(document.body, {
      clipboardData: { getData: () => "abc-" },
    });
    expect(notCancelled).toBe(true);
    expect(digits()).toBe("12");
  });

  it("leaves a paste into another field alone", async () => {
    render(<Harness />);
    const user = userEvent.setup();
    await user.click(screen.getByLabelText("elsewhere"));
    await user.paste("123456");
    expect(digits()).toBe("");
    expect(screen.getByLabelText("elsewhere")).toHaveValue("123456");
  });

  it("takes a typed digit and moves on, ignoring letters", async () => {
    render(<Harness />);
    const user = userEvent.setup();
    await user.click(cells()[0]!);
    await user.keyboard("4a1");
    expect(digits()).toBe("41");
    expect(cells()[2]).toHaveFocus();
  });

  it("takes a whole code that arrives in one cell, as an autofill does", () => {
    render(<Harness />);
    fireEvent.change(cells()[0]!, { target: { value: "419207" } });
    expect(digits()).toBe("419207");
  });

  it("deletes with Backspace, back into the cell before, and walks with the arrows", async () => {
    render(<Harness initial="41" />);
    const user = userEvent.setup();
    await user.click(cells()[2]!);
    await user.keyboard("{Backspace}");
    expect(digits()).toBe("4");
    expect(cells()[1]).toHaveFocus();
    await user.keyboard("{ArrowLeft}");
    expect(cells()[0]).toHaveFocus();
    await user.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}");
    expect(cells()[3]).toHaveFocus();
  });

  it("leaves a modified key to the browser", () => {
    render(<Harness initial="41" />);
    const cell = cells()[1]!;
    cell.focus();
    for (const key of ["Backspace", "ArrowLeft", "ArrowRight"]) {
      for (const held of ["altKey", "ctrlKey", "metaKey"]) {
        const notCancelled = fireEvent.keyDown(cell, { key, [held]: true });
        expect(notCancelled, `${held} ${key}`).toBe(true);
      }
    }
    expect(digits()).toBe("41");
    expect(cell).toHaveFocus();
  });

  it("marks a cell filled, and every cell on an error", () => {
    const { unmount } = render(<Harness initial="4" />);
    expect(cells()[0]).toHaveAttribute("data-state", "filled");
    expect(cells()[1]).toHaveAttribute("data-state", "empty");
    unmount();
    render(<Harness initial="419207" error />);
    for (const cell of cells()) {
      expect(cell).toHaveAttribute("data-state", "error");
      expect(cell).toHaveAttribute("aria-invalid", "true");
      expect(tokens(cell)).toContain("border-state-danger");
      expect(tokens(cell)).toContain("border-[2px]");
      expect(tokens(cell)).toContain("bg-state-danger-soft");
    }
  });
});

describe("Rack", () => {
  it("draws a tooth for each step and the tag line", () => {
    render(
      <Rack
        teeth={["done", "current", "todo"]}
        tag="TOOTH 02 OF 03 · EMAIL A CODE"
      />,
    );
    const teeth = [...document.querySelectorAll("[data-part='tooth']")];
    expect(teeth.map((tooth) => tooth.getAttribute("data-state"))).toEqual([
      "done",
      "current",
      "todo",
    ]);
    const faces = teeth.map((tooth) => tokens(tooth.querySelector("path")!));
    expect(faces[0]).toEqual(
      expect.arrayContaining(["fill-ink-strong", "stroke-ink-strong"]),
    );
    expect(faces[1]).toEqual(
      expect.arrayContaining(["fill-signal-base", "stroke-ink-strong"]),
    );
    expect(faces[2]).toEqual(
      expect.arrayContaining(["fill-none", "stroke-rule-faint"]),
    );
    for (const tooth of teeth) {
      expect(tooth.querySelector("path")).toHaveAttribute(
        "d",
        "M1 3L1 23L40 23Z",
      );
    }
    const tag = screen.getByText("TOOTH 02 OF 03 · EMAIL A CODE");
    expect(tokens(tag)).toContain("type-label");
    expect(tag).toHaveAttribute("data-part", "rack-tag");
  });

  it("draws no tooth for a rack of words only", () => {
    render(<Rack teeth={[]} tag="YOUR KEY · ADA" />);
    expect(document.querySelector("[data-part='tooth']")).toBeNull();
    expect(screen.getByText("YOUR KEY · ADA")).toBeInTheDocument();
  });
});

describe("Banner", () => {
  it("says a word and a sentence, and an error is an alert", () => {
    const { rerender } = render(
      <Banner kind="info" word="NOTE">
        Codes stay good for ten minutes.
      </Banner>,
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "NOTECodes stay good for ten minutes.",
    );
    rerender(
      <Banner kind="error" word="SLIPPED · TRY 1 OF 3">
        That code did not match. Two more tries.
      </Banner>,
    );
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("SLIPPED · TRY 1 OF 3");
    expect(tokens(alert)).toEqual(
      expect.arrayContaining([
        "bg-state-danger-soft",
        "border-state-danger",
        "border-l-[4px]",
      ]),
    );
    expect(tokens(alert)).not.toContain("border-[1.5px]");
    rerender(
      <Banner kind="success" word="ENGAGED">
        Signed in.
      </Banner>,
    );
    expect(tokens(screen.getByRole("status"))).toContain("border-state-ok");
    expect(tokens(screen.getByRole("status"))).toContain("bg-paper-raised");
  });

  it("has a signal bar for a note, and the body in ink", () => {
    render(
      <Banner kind="info" word="NOTE">
        Sentence.
      </Banner>,
    );
    const banner = screen.getByRole("status");
    expect(tokens(banner)).toEqual(
      expect.arrayContaining(["border-signal-base", "bg-paper-raised"]),
    );
    expect(tokens(screen.getByText("Sentence."))).toContain("text-ink-strong");
  });
});

describe("Tabs", () => {
  const TABS = [
    { id: "profile", label: "01 PROFILE" },
    { id: "devices", label: "02 DEVICES" },
    { id: "apps", label: "03 APPS" },
  ];

  function Harness(props: {
    onSelect?: (id: string) => void;
    initial?: string;
  }): ReactNode {
    const [current, setCurrent] = useState(props.initial ?? "profile");
    return (
      <Tabs
        label="Your key"
        tabs={TABS}
        current={current}
        onSelect={(id) => {
          props.onSelect?.(id);
          setCurrent(id);
        }}
      />
    );
  }

  const bar = (tab: HTMLElement): Element =>
    tab.querySelector("[aria-hidden='true']")!;

  it("is a tablist of tabs, the current one marked by an orange bar", () => {
    render(<Harness />);
    const list = screen.getByRole("tablist", { name: "Your key" });
    const tabs = within(list).getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      "01 PROFILE",
      "02 DEVICES",
      "03 APPS",
    ]);
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    expect(tokens(tabs[0]!)).toContain("text-ink-strong");
    expect(tokens(bar(tabs[0]!))).toContain("bg-signal-base");
    expect(tokens(bar(tabs[0]!))).toContain("h-[3px]");
    expect(tabs[1]).toHaveAttribute("aria-selected", "false");
    expect(tokens(tabs[1]!)).toContain("text-ink-muted");
    expect(tokens(bar(tabs[1]!))).not.toContain("bg-signal-base");
    expect(tabs.map((tab) => tab.tabIndex)).toEqual([0, -1, -1]);
  });

  it("keeps the first tab tabbable when the current one matches none", () => {
    render(<Harness initial="missing" />);
    expect(screen.getAllByRole("tab").map((tab) => tab.tabIndex)).toEqual([
      0, -1, -1,
    ]);
  });

  it("moves with the arrow keys, selecting and focusing, and stops at the ends", async () => {
    const onSelect = vi.fn();
    render(<Harness onSelect={onSelect} />);
    const tabs = screen.getAllByRole("tab");
    const user = userEvent.setup();
    await user.tab();
    expect(tabs[0]).toHaveFocus();
    await user.keyboard("{ArrowLeft}");
    await user.keyboard("{Home}");
    expect(onSelect).not.toHaveBeenCalled();
    expect(tabs[0]).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    expect(tabs[1]).toHaveFocus();
    expect(tabs[1]).toHaveAttribute("aria-selected", "true");
    expect(tabs[0]).toHaveAttribute("aria-selected", "false");
    expect(onSelect).toHaveBeenLastCalledWith("devices");
    await user.keyboard("{ArrowRight}{ArrowRight}");
    expect(tabs[2]).toHaveFocus();
    expect(tabs[2]).toHaveAttribute("aria-selected", "true");
    expect(onSelect).toHaveBeenLastCalledWith("apps");
    expect(onSelect).toHaveBeenCalledTimes(2);
    await user.keyboard("{End}");
    expect(onSelect).toHaveBeenCalledTimes(2);
    await user.keyboard("{ArrowLeft}");
    expect(tabs[1]).toHaveFocus();
    expect(onSelect).toHaveBeenCalledTimes(3);
    await user.keyboard("{Home}");
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    expect(onSelect).toHaveBeenCalledTimes(4);
    await user.keyboard("{End}");
    expect(tabs[2]).toHaveAttribute("aria-selected", "true");
    expect(onSelect).toHaveBeenCalledTimes(5);
  });

  it("selects on a click, and says nothing for a click on the current tab", async () => {
    const onSelect = vi.fn();
    render(<Harness onSelect={onSelect} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("tab", { name: "01 PROFILE" }));
    expect(onSelect).not.toHaveBeenCalled();
    await user.click(screen.getByRole("tab", { name: "03 APPS" }));
    expect(screen.getByRole("tab", { name: "03 APPS" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith("apps");
  });

  it("leaves a modified arrow to the browser", () => {
    const onSelect = vi.fn();
    render(<Harness onSelect={onSelect} />);
    const tab = screen.getAllByRole("tab")[0]!;
    tab.focus();
    for (const held of ["altKey", "ctrlKey", "metaKey"]) {
      const notCancelled = fireEvent.keyDown(tab, {
        key: "ArrowRight",
        [held]: true,
      });
      expect(notCancelled, held).toBe(true);
    }
    expect(onSelect).not.toHaveBeenCalled();
    expect(tab).toHaveFocus();
  });
});

describe("ListRow", () => {
  it("shows a title, a meta line and one action", async () => {
    const onClick = vi.fn();
    render(
      <ul>
        <ListRow
          title="Chrome on Windows"
          meta="Jakarta · active now"
          action={
            <Button kind="ghost" onClick={onClick}>
              Sign out
            </Button>
          }
        />
      </ul>,
    );
    const row = screen.getByRole("listitem");
    expect(row).toHaveAttribute("data-part", "row");
    expect(within(row).getByText("Chrome on Windows")).toBeInTheDocument();
    expect(within(row).getByText("Jakarta · active now")).toBeInTheDocument();
    await userEvent.setup().click(within(row).getByRole("button"));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(row.querySelector("[data-part='strike']")).not.toBeNull();
  });

  it("sets the meta in the data face with 14 above and below, and a strike line a transform can draw", () => {
    render(
      <ul>
        <ListRow title="T" meta="M" />
      </ul>,
    );
    const row = screen.getByRole("listitem");
    expect(tokens(screen.getByText("M"))).toContain("type-data");
    expect(tokens(screen.getByText("T"))).toContain("type-body-strong");
    expect(tokens(row)).toContain("py-[14px]");
    const strike = row.querySelector("[data-part='strike']")!;
    expect(tokens(strike)).toContain("[transform:scaleX(0)]");
    expect(tokens(strike)).not.toContain("scale-x-0");
    expect(tokens(strike)).toContain("origin-left");
  });

  it("draws no action when it has none", () => {
    render(
      <ul>
        <ListRow title="Notes" meta="first-party" />
      </ul>,
    );
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("Stamp", () => {
  const LINES: Record<StampKind, [string, string]> = {
    for: ["FOR WIKI", "BACK TO wiki.example.org"],
    signed: ["SIGNED", "ADA · 09:12"],
    denied: ["DENIED", "NOTHING WAS SENT"],
    copied: ["COPIED", "SHOWN ONCE"],
    approved: ["APPROVED", "CHECKED BY YOU"],
    "key-cut": ["KEY CUT", "ONE MORE TOOTH"],
  };

  it.each(Object.entries(LINES) as [StampKind, [string, string]][])(
    "renders the %s stamp with its two lines",
    (kind, lines) => {
      render(<Stamp kind={kind} lines={lines} />);
      const stamp = document.querySelector("[data-part='stamp']")!;
      expect(stamp).toHaveAttribute("data-kind", kind);
      expect(within(stamp as HTMLElement).getByText(lines[0])).toBeVisible();
      expect(within(stamp as HTMLElement).getByText(lines[1])).toBeVisible();
      expect(tokens(stamp)).toContain("pointer-events-none");
    },
  );

  it("draws a 2.5 outer stroke round a 1 inner stroke", () => {
    render(<Stamp kind="for" lines={LINES.for} />);
    const stamp = document.querySelector("[data-part='stamp']")!;
    expect(tokens(stamp)).toContain("border-[2.5px]");
    const inner = stamp.firstElementChild!;
    expect(tokens(inner)).toContain("border");
    expect(tokens(inner)).toContain("border-current");
  });

  it("is red only when it denies and green when it signs or approves", () => {
    const colour = (kind: StampKind): string[] => {
      const { unmount } = render(<Stamp kind={kind} lines={LINES[kind]} />);
      const list = tokens(document.querySelector("[data-part='stamp']")!);
      unmount();
      return list.filter((name) => /^text-(ink|state)-/.test(name));
    };
    expect(colour("denied")).toEqual(["text-state-danger"]);
    expect(colour("approved")).toEqual(["text-state-ok"]);
    expect(colour("signed")).toEqual(["text-state-ok"]);
    for (const kind of ["for", "copied", "key-cut"] as const) {
      expect(colour(kind)).toEqual(["text-ink-strong"]);
    }
  });
});

describe("RevisionCloud", () => {
  it("draws a closed scalloped outline and the delta number", () => {
    render(<RevisionCloud delta={2} width={408} height={120} />);
    const cloud = document.querySelector("[data-part='cloud']")!;
    const d = cloud.getAttribute("d")!;
    expect(d.startsWith("M")).toBe(true);
    expect(d.endsWith("Z")).toBe(true);
    expect(d.match(/A12 12 0 0 1/g)).toHaveLength(40);
    expect(document.querySelector("[data-part='delta']")).toHaveTextContent(
      "2",
    );
    expect(
      document
        .querySelector("[data-part='delta']")!
        .parentElement!.getAttribute("transform"),
    ).toBe("translate(392 -16)");
    expect(tokens(cloud)).toContain("stroke-state-danger");
    expect(document.querySelector("svg")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
  });

  it("scallops more for a larger box", () => {
    const arcs = (width: number, height: number): number => {
      const { unmount } = render(
        <RevisionCloud delta={1} width={width} height={height} />,
      );
      const count = (
        document
          .querySelector("[data-part='cloud']")!
          .getAttribute("d")!
          .match(/A/g) ?? []
      ).length;
      unmount();
      return count;
    };
    expect(arcs(600, 200)).toBeGreaterThan(arcs(300, 100));
  });
});

describe("LockoutTag", () => {
  it("hangs a word, its lines, a countdown and a signature", () => {
    render(
      <LockoutTag
        word="DANGER"
        lines={["LOCKED", "OUT"]}
        countdown="14:59"
        signed="SIGNED: PAWL"
      />,
    );
    const tag = document.querySelector("[data-part='lockout']")!;
    expect(tag).toHaveAttribute("data-word", "DANGER");
    expect(tag).toHaveTextContent("DANGER");
    expect(tag).toHaveTextContent("LOCKED");
    expect(tag).toHaveTextContent("OUT");
    expect(tag).toHaveTextContent("SIGNED: PAWL");
    expect(screen.getByRole("timer")).toHaveTextContent("14:59");
    expect(tag.querySelector("[data-part='string']")).not.toBeNull();
    expect(tag.querySelector("[data-part='hole']")).not.toBeNull();
    expect(tokens(tag)).toContain("origin-[50%_44px]");
  });

  it("sets the lines in the display face and the countdown in the data face", () => {
    render(
      <LockoutTag word="DANGER" lines={["LOCKED", "OUT"]} countdown="14:59" />,
    );
    const lines = screen.getByText("LOCKED").parentElement!;
    expect(tokens(lines)).toEqual(
      expect.arrayContaining(["font-display", "text-[24px]", "font-bold"]),
    );
    expect(tokens(lines)).toContain("leading-[0.95]");
    const count = screen.getByRole("timer");
    expect(tokens(count)).toEqual(
      expect.arrayContaining(["font-mono", "text-[18px]", "text-state-danger"]),
    );
    expect(screen.getByText("SIGNED: PAWL")).toBeInTheDocument();
  });

  it("draws no countdown when it has none, and a word for each tag", () => {
    for (const word of ["DANGER", "HOLD", "NOTICE"] as const) {
      const { unmount } = render(
        <LockoutTag word={word} lines={["HOLD", "ON"]} />,
      );
      expect(screen.queryByRole("timer")).toBeNull();
      expect(document.querySelector("[data-part='lockout']")).toHaveAttribute(
        "data-word",
        word,
      );
      unmount();
    }
  });

  it("is red for danger alone, amber for a hold and ink for a notice", () => {
    const html = (word: "DANGER" | "HOLD" | "NOTICE"): string => {
      const { unmount } = render(
        <LockoutTag word={word} lines={["X"]} countdown="1" />,
      );
      const text = document.querySelector("[data-part='lockout']")!.innerHTML;
      unmount();
      return text;
    };
    expect(html("DANGER")).toContain("fill-state-danger");
    expect(html("DANGER")).toContain("text-state-danger");
    expect(html("HOLD")).toContain("fill-state-warn");
    expect(html("HOLD")).not.toContain("state-danger");
    expect(html("NOTICE")).toContain("fill-ink-strong");
    expect(html("NOTICE")).not.toContain("state-danger");
    expect(html("NOTICE")).not.toContain("state-warn");
  });
});

describe("HubPlate", () => {
  it("is the part the motion flips, with two lines", () => {
    render(<HubPlate top="TOOTH" bottom="02/03" />);
    const hub = document.querySelector("[data-part='hub']")!;
    expect(hub).toHaveTextContent("TOOTH02/03");
    expect(hub.querySelectorAll("[data-glyph]")).toHaveLength(10);
    expect(tokens(hub)).toContain("whitespace-nowrap");
  });

  it("sits in the World's panel layer, outside the drawing", () => {
    const { container } = render(
      <World
        issuer="https://id.example.test"
        titleBlock={{
          client: "—",
          holder: "GUEST",
          session: "NOT ENGAGED",
          rev: "D · 3ff810f",
        }}
      >
        <HubPlate top="TOOTH" bottom="01/03" />
      </World>,
    );
    expect(container.querySelector("svg [data-part='hub']")).toBeNull();
    expect(
      container.querySelectorAll("[data-layer] [data-part='hub']"),
    ).toHaveLength(1);
  });
});

describe("Released", () => {
  it("says RELEASED over Signed out., and where the person goes back to when there is an app", () => {
    const { container } = render(<Released back="Wiki" titleId="out" />);
    const part = container.querySelector('[data-part="released"]')!;
    expect(part.firstElementChild).toHaveTextContent("RELEASED");
    expect(
      within(part as HTMLElement).getByRole("heading", { name: "Signed out." }),
    ).toHaveAttribute("id", "out");
    expect(part.querySelector('[data-part="back"]')).toHaveTextContent(
      "Back to Wiki…",
    );
  });

  it("offers what its caller puts under it when no app is waiting", () => {
    const { container } = render(
      <Released>
        <a href="/">Sign in again</a>
      </Released>,
    );
    expect(container.querySelector('[data-part="back"]')).toBeNull();
    expect(screen.getByRole("link", { name: "Sign in again" })).toBeVisible();
  });

  it("is plain markup that needs no DOM, for the Worker's logout page", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    expect(renderToStaticMarkup(<Released back="Wiki" />)).toContain(
      "Back to Wiki…",
    );
  });
});

describe("the small parts", () => {
  it("draws the cooldown dial with a needle that turns about its centre", () => {
    render(<CooldownDial angle={90} />);
    const needle = document.querySelector<SVGGElement>("[data-part='needle']")!;
    expect(needle.style.transformOrigin).toBe("28px 28px");
    expect(needle.style.transform).toBe("rotate(90deg)");
    expect(document.querySelector("svg")).toHaveAttribute("width", "56");
  });

  it("marks sixty ticks, a heavier one every five, and a needle 21 long", () => {
    render(<CooldownDial />);
    const lines = [...document.querySelectorAll("line")];
    const needle = document.querySelector("[data-part='needle'] line")!;
    expect(needle).toHaveAttribute("y2", "7");
    expect(needle).toHaveAttribute("stroke-width", "2");
    const ticks = lines.filter((line) => line !== needle);
    expect(ticks).toHaveLength(60);
    const weights = ticks.map((line) => line.getAttribute("stroke-width"));
    expect(weights.filter((weight) => weight === "1.25")).toHaveLength(12);
    expect(weights.filter((weight) => weight === "0.75")).toHaveLength(48);
    expect(ticks[0]).toHaveAttribute("y1", "9");
    expect(ticks[1]).toHaveAttribute("y1", "6");
    expect(document.querySelector("circle")).toHaveAttribute(
      "stroke-width",
      "1.25",
    );
  });

  it("draws the safety pin as a rod, a cap and a ring, with no text", () => {
    render(<SafetyPin />);
    const pin = document.querySelector("[data-part='pin']")!;
    expect(pin).toHaveAttribute("viewBox", "0 0 40 90");
    expect(pin).toHaveAttribute("aria-hidden", "true");
    expect(pin.textContent).toBe("");
    expect(tokens(pin.querySelector("[data-rod]")!)).toContain(
      "fill-signal-base",
    );
  });

  it("writes three lines on a sticky note", () => {
    render(
      <StickyNote
        title="NOT ON THIS DRAWING."
        body="SEE SHEET 4 OF 3."
        signature="— the drafter"
      />,
    );
    const note = document.querySelector("[data-part='note']")!;
    expect(note).toHaveTextContent("NOT ON THIS DRAWING.");
    expect(note).toHaveTextContent("SEE SHEET 4 OF 3.");
    expect(note).toHaveTextContent("— the drafter");
    expect(tokens(note)).toEqual(
      expect.arrayContaining(["bg-signal-soft", "px-[20px]", "pt-[24px]"]),
    );
    expect(tokens(note).some((name) => name.startsWith("border"))).toBe(false);
    expect(tokens(note).some((name) => name.startsWith("shadow-["))).toBe(true);
    expect(tokens(screen.getByText("SEE SHEET 4 OF 3."))).toContain(
      "type-data",
    );
    expect(tokens(screen.getByText("— the drafter"))).toContain("type-data");
    expect(tokens(screen.getByText("NOT ON THIS DRAWING."))).toContain(
      "text-[26px]",
    );
  });

  it("draws a coffee ring that wipes on a click, and hides from the reader", async () => {
    const onWipe = vi.fn();
    render(<CoffeeRing onWipe={onWipe} />);
    const ring = document.querySelector("[data-part='ring']")!;
    expect(ring).toHaveAttribute("aria-hidden", "true");
    await userEvent.setup().click(ring);
    expect(onWipe).toHaveBeenCalledTimes(1);
  });

  it("draws the coffee ring in warn at three strengths", () => {
    render(<CoffeeRing />);
    const shapes = [...document.querySelectorAll("[data-part='ring'] > *")];
    expect(
      shapes.map((shape) =>
        tokens(shape).find((name) => name.startsWith("stroke-")),
      ),
    ).toEqual([
      "stroke-state-warn/35",
      "stroke-state-warn/20",
      "stroke-state-warn/30",
    ]);
    expect(shapes.map((shape) => shape.getAttribute("stroke-width"))).toEqual([
      "7",
      "3",
      "10",
    ]);
  });

  it("takes a command, shows the history, and submits on Enter", async () => {
    const onSubmit = vi.fn();
    function Line(): ReactNode {
      const [value, setValue] = useState("");
      return (
        <CommandLine
          history={["Command: Z", "ZOOM  Specify corner of window: E"]}
          value={value}
          onChange={setValue}
          onSubmit={(command) => {
            onSubmit(command);
            setValue("");
          }}
        />
      );
    }
    render(<Line />);
    const user = userEvent.setup();
    const input = screen.getByLabelText("Command");
    expect(input).toHaveFocus();
    expect(screen.getByText("Command: Z")).toBeInTheDocument();
    await user.keyboard("regen");
    expect(document.querySelector("[data-part='command']")).toHaveTextContent(
      "Command: regen█",
    );
    await user.keyboard("{Enter}");
    expect(onSubmit).toHaveBeenCalledWith("regen");
    expect(input).toHaveValue("");
  });

  it("is a dark bar, the history in sunk paper and the live line in raised paper", () => {
    render(
      <CommandLine
        history={["Command: Z"]}
        value=""
        onChange={() => undefined}
        onSubmit={() => undefined}
      />,
    );
    const bar = document.querySelector("[data-part='command']")!;
    expect(tokens(bar)).toEqual(
      expect.arrayContaining([
        "bg-ink-strong",
        "text-paper-raised",
        "type-data",
        "px-[16px]",
        "pt-[10px]",
        "pb-[12px]",
      ]),
    );
    expect(tokens(screen.getByRole("list"))).toContain("text-paper-sunk");
    expect(tokens(screen.getByRole("list"))).not.toContain("text-ink-muted");
  });
});

describe("the long values of a real person, in a detail of 735 units", () => {
  const EMAIL = `${"x".repeat(51)}@example.test`;
  const USERNAME = "u".repeat(24);
  const CLIENT = "c".repeat(40);
  const DEVICE = "Chrome-on-Windows-Eleven-Enterprise-Build-26100-Jakarta";
  const URL_TEXT = `https://${"z".repeat(60)}.example.test/callback`;
  const LONG = [EMAIL, USERNAME, CLIENT, DEVICE, URL_TEXT];

  function Panel(): ReactNode {
    return (
      <section
        data-testid="panel"
        style={{ width: 735 }}
        className="flex flex-col"
      >
        <Rack
          teeth={["done", "current", "todo"]}
          tag={`TOOTH 02 OF 03 · ${EMAIL}`}
        />
        <Field
          state="filled"
          label={`USERNAME ${USERNAME}`}
          hint={`Sent to ${EMAIL}`}
          defaultValue={USERNAME}
        />
        <Banner kind="info" word={`FOR ${CLIENT}`}>
          {`Sent to ${EMAIL}. Return to ${URL_TEXT}.`}
        </Banner>
        <ul className="m-0 min-w-0 list-none p-0">
          <ListRow
            title={DEVICE}
            meta={`Jakarta · ${CLIENT} · ${EMAIL}`}
            action={<Button kind="ghost">Sign out</Button>}
          />
        </ul>
        <Stamp kind="for" lines={[`FOR ${CLIENT}`, `BACK TO ${URL_TEXT}`]} />
        <LockoutTag word="DANGER" lines={[EMAIL]} countdown="14:59" />
        <Tabs
          label="Sections"
          tabs={[{ id: "a", label: `01 ${USERNAME}` }]}
          current="a"
          onSelect={() => undefined}
        />
        <Button kind="primary" full>
          {`Continue as ${EMAIL}`}
        </Button>
      </section>
    );
  }

  function owners(root: Element): Element[] {
    const found: Element[] = [];
    const walk = (node: Element): void => {
      for (const child of node.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) {
          const text = child.textContent ?? "";
          if (LONG.some((value) => text.includes(value.slice(0, 12)))) {
            found.push(node);
          }
        } else if (child instanceof Element) walk(child);
      }
    };
    walk(root);
    return found;
  }

  it("lets every value wrap anywhere instead of widening its part", () => {
    render(<Panel />);
    const panel = screen.getByTestId("panel");
    const text = owners(panel);
    expect(text.length).toBeGreaterThan(8);
    for (const node of text) {
      const wraps =
        tokens(node).includes("[overflow-wrap:anywhere]") ||
        tokens(node).some((name) => ["truncate", "break-all"].includes(name));
      const ancestor = node.closest("[class*='[overflow-wrap:anywhere]']");
      expect(
        wraps || ancestor !== null,
        `${node.tagName} ${node.className}`,
      ).toBe(true);
    }
  });

  it("lets every flex or grid child shrink below its content", () => {
    render(<Panel />);
    const panel = screen.getByTestId("panel");
    const lacking: string[] = [];
    for (const node of panel.querySelectorAll("*")) {
      const parent = node.parentElement!;
      if (
        !tokens(parent).some((name) =>
          ["flex", "inline-flex", "grid", "inline-grid"].includes(name),
        )
      ) {
        continue;
      }
      if (node.namespaceURI === "http://www.w3.org/2000/svg") continue;
      if (
        !tokens(node).includes("min-w-0") &&
        !tokens(node).includes("shrink-0") &&
        !tokens(node).includes("absolute")
      ) {
        lacking.push(`${parent.tagName} > ${node.tagName} ${node.className}`);
      }
    }
    expect(lacking).toEqual([]);
  });

  it("gives the rack's tag line and the lockout tag different hooks", () => {
    render(<Panel />);
    const panel = screen.getByTestId("panel");
    expect(panel.querySelectorAll("[data-part='tag']")).toHaveLength(0);
    expect(panel.querySelectorAll("[data-part='rack-tag']")).toHaveLength(1);
    expect(panel.querySelectorAll("[data-part='lockout']")).toHaveLength(1);
  });

  it("keeps the title block's cells to one line with an ellipsis", () => {
    const { container } = render(
      <World
        issuer="https://id.example.test"
        titleBlock={{
          client: CLIENT,
          holder: EMAIL,
          session: "ENGAGED · 7 DAYS",
          rev: "D · 3ff810f",
        }}
      />,
    );
    const block = container.querySelector("[data-part='title-block']")!;
    for (const cell of block.querySelectorAll("[data-cell]")) {
      expect(tokens(cell)).toContain("min-w-0");
      expect(tokens(cell.querySelector("[data-value]")!)).toContain("truncate");
    }
  });
});

describe("ButtonLink", () => {
  it("is a link that looks like the button of its kind, with the arrow", () => {
    render(
      <ButtonLink kind="secondary" href="/elsewhere">
        Stay signed in
      </ButtonLink>,
    );
    const link = screen.getByRole("link", { name: /Stay signed in/ });
    expect(link).toHaveAttribute("href", "/elsewhere");
    expect(link).toHaveAttribute("data-kind", "secondary");
    for (const name of [
      "type-button",
      "border-[1.5px]",
      "px-[22px]",
      "inline-flex",
      "no-underline",
    ]) {
      expect(tokens(link)).toContain(name);
    }
    expect(link).toHaveTextContent("→");
  });

  it("leaves the arrow off a back link", () => {
    render(
      <ButtonLink kind="ghost" href="/">
        ‹ Back
      </ButtonLink>,
    );
    expect(screen.getByRole("link")).not.toHaveTextContent("→");
  });
});
