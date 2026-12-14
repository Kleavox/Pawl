import { describe, expect, it } from "vitest";

import {
  angleOf,
  BACK,
  backLabel,
  cardLabel,
  framingOf,
  hubOf,
  initialFlow,
  methodChoices,
  pageOf,
  poseOf,
  rackOf,
  rackTag,
  reduceFlow,
  sectionOf,
  VIEWS,
  type PassState,
  type PassView,
} from "./flow";

describe("methodChoices", () => {
  it("numbers the methods it can offer, in order", () => {
    expect(methodChoices({ google: true, github: false })).toEqual([
      { key: "1", method: "passkey" },
      { key: "2", method: "email" },
      { key: "3", method: "google" },
      { key: "4", method: "password" },
    ]);
    expect(methodChoices({ google: true, github: true })).toEqual([
      { key: "1", method: "passkey" },
      { key: "2", method: "email" },
      { key: "3", method: "google" },
      { key: "4", method: "github" },
      { key: "5", method: "password" },
    ]);
  });
});

describe("the email code", () => {
  it("takes six digits and no more", () => {
    let s = reduceFlow(
      { ...initialFlow(), view: "code", email: "a@b.test" },
      { type: "digit", digit: "1" },
    );
    for (const d of "23456") s = reduceFlow(s, { type: "digit", digit: d });
    expect(s.digits).toBe("123456");
    expect(reduceFlow(s, { type: "digit", digit: "7" }).digits).toBe("123456");
  });

  it("takes the cells' whole value, digits only, six at most", () => {
    const code = { ...initialFlow(), view: "code" as const };
    expect(reduceFlow(code, { type: "digits", digits: "12a3" }).digits).toBe(
      "123",
    );
    expect(
      reduceFlow(code, { type: "digits", digits: "123456789" }).digits,
    ).toBe("123456");
    expect(
      reduceFlow({ ...code, busy: true }, { type: "digits", digits: "1" }),
    ).toMatchObject({ digits: "" });
    const methods = { ...initialFlow(), view: "methods" as const };
    expect(reduceFlow(methods, { type: "digits", digits: "1" })).toBe(methods);
  });

  it("ignores digits on any other view", () => {
    const methods = { ...initialFlow(), view: "methods" as const };
    expect(reduceFlow(methods, { type: "digit", digit: "1" })).toBe(methods);
  });

  it("erases a digit, and on an empty code steps back to the email with the address kept", () => {
    const one = {
      ...initialFlow(),
      view: "code" as const,
      email: "a@b.test",
      digits: "1",
    };
    const empty = reduceFlow(one, { type: "erase" });
    expect(empty.digits).toBe("");
    const back = reduceFlow(empty, { type: "erase" });
    expect(back.view).toBe("email");
    expect(back.email).toBe("a@b.test");
  });

  it("opens the code step with the address kept and nothing typed", () => {
    const sent = reduceFlow(
      { ...initialFlow(), view: "email", digits: "99" },
      { type: "code-sent", email: "a@b.test", at: 7 },
    );
    expect([sent.view, sent.email, sent.digits, sent.codeAt]).toEqual([
      "code",
      "a@b.test",
      "",
      7,
    ]);
  });

  it("keeps a wrong code in its cells, counts the slip and shows only the API's count", () => {
    const typed = { ...initialFlow(), view: "code" as const, digits: "123456" };
    const wrong = reduceFlow(typed, {
      type: "code-rejected",
      attemptsLeft: 2,
      attemptsAllowed: 3,
      restSeconds: 900,
    });
    expect(wrong).toMatchObject({
      view: "code",
      digits: "123456",
      rejected: "123456",
      slips: 1,
      attemptsLeft: 2,
      attemptsAllowed: 3,
      restLength: 900,
      busy: false,
    });
    const again = reduceFlow(wrong, {
      type: "code-rejected",
      attemptsLeft: 1,
      attemptsAllowed: 3,
    });
    expect([again.slips, again.attemptsLeft]).toEqual([2, 1]);
  });

  it("never locks on its own count: only the API's rest does", () => {
    let state: PassState = {
      ...initialFlow(),
      view: "code",
      email: "a@b.test",
      digits: "123456",
    };
    for (let slip = 0; slip < 6; slip += 1) {
      state = reduceFlow(state, {
        type: "code-rejected",
        attemptsLeft: 9,
        attemptsAllowed: 9,
      });
      expect(state.view).toBe("code");
    }
    const rested = reduceFlow(state, { type: "rested", seconds: 840 });
    expect(rested).toMatchObject({
      view: "locked",
      email: "a@b.test",
      locked: true,
      rest: 840,
      digits: "",
    });
  });

  it("starts a new code with the next digit once a wrong one has been shown, and clears it only if it is still there", () => {
    const wrong = reduceFlow(
      { ...initialFlow(), view: "code" as const, digits: "123456" },
      { type: "code-rejected", attemptsLeft: 2, attemptsAllowed: 3 },
    );
    const started = reduceFlow(wrong, { type: "digit", digit: "7" });
    expect(started).toMatchObject({ digits: "7", rejected: null });
    expect(
      reduceFlow(wrong, { type: "cleared", digits: "123456" }),
    ).toMatchObject({ digits: "", rejected: null });
    expect(reduceFlow(started, { type: "cleared", digits: "123456" })).toBe(
      started,
    );
  });

  it("lets the same code be sent again once it has been cleared, or when it is asked for", () => {
    const wrong = reduceFlow(
      { ...initialFlow(), view: "code" as const, digits: "123456" },
      { type: "code-rejected", attemptsLeft: 2, attemptsAllowed: 3 },
    );
    const retried = reduceFlow(wrong, { type: "retry" });
    expect(retried).toMatchObject({ digits: "123456", rejected: null });
    const cleared = reduceFlow(wrong, { type: "cleared", digits: "123456" });
    expect(
      reduceFlow(reduceFlow(cleared, { type: "digits", digits: "12345" }), {
        type: "digit",
        digit: "6",
      }),
    ).toMatchObject({ digits: "123456", rejected: null });
  });

  it("starts the cooldown again, with nothing typed and no slips, when a new code is sent", () => {
    const wrong = reduceFlow(
      { ...initialFlow(), view: "code" as const, digits: "123456" },
      { type: "code-rejected", attemptsLeft: 2, attemptsAllowed: 3 },
    );
    expect(reduceFlow(wrong, { type: "resent", at: 9 })).toMatchObject({
      view: "code",
      digits: "",
      slips: 0,
      attemptsLeft: null,
      rejected: null,
      codeAt: 9,
    });
  });

  it("carries the address from the ways in to the email step", () => {
    const state = reduceFlow(
      { ...initialFlow(), view: "methods" },
      { type: "email", email: "a@b.test" },
    );
    expect(state.email).toBe("a@b.test");
    expect(reduceFlow(state, { type: "open", view: "email" }).email).toBe(
      "a@b.test",
    );
  });

  it("hands off to the app once engaged, by passkey or otherwise", () => {
    const state = reduceFlow(
      { ...initialFlow(), view: "methods" },
      { type: "engaged", via: "passkey" },
    );
    expect(state).toMatchObject({ view: "engaged", via: "passkey" });
  });

  it("returns a code that is locked, or has run out, to the email", () => {
    const typed = { ...initialFlow(), view: "code" as const, digits: "123456" };
    const locked = reduceFlow(typed, {
      type: "code-locked",
      text: "Too many tries.",
    });
    expect(locked.view).toBe("email");
    expect(locked.say).toEqual({ kind: "error", text: "Too many tries." });
    expect(locked.locked).toBe(false);
  });

  it("keeps the time the API gave a lockout, for the title block", () => {
    const typed = { ...initialFlow(), view: "code" as const, digits: "123456" };
    expect(
      reduceFlow(typed, {
        type: "code-locked",
        text: "Too many wrong codes.",
        locked: true,
        rest: 540,
      }),
    ).toMatchObject({ locked: true, rest: 540 });
    expect(
      reduceFlow(typed, { type: "code-locked", text: "Gone." }).rest,
    ).toBeNull();
  });

  it("remembers a lockout until the next step opens", () => {
    const typed = { ...initialFlow(), view: "code" as const, digits: "123456" };
    const locked = reduceFlow(typed, {
      type: "code-locked",
      text: "Too many tries.",
      locked: true,
    });
    expect(locked.locked).toBe(true);
    expect(
      reduceFlow(locked, { type: "code-sent", email: "a@b.test", at: 1 })
        .locked,
    ).toBe(false);
  });
});

describe("the safety catch", () => {
  const delete_ = { ...initialFlow(), view: "delete" as const };
  const caught = reduceFlow(delete_, { type: "catch", what: "delete account" });

  it("opens on its own view, remembers where it came from and what it was asked for", () => {
    expect(caught).toMatchObject({
      view: "catch",
      confirming: "delete",
      catching: "delete account",
      busy: false,
    });
  });

  it("is asked again while it is open without making itself the place to go back to", () => {
    const again = reduceFlow(caught, {
      type: "catch",
      what: "remove a passkey",
    });
    expect(again).toMatchObject({
      view: "catch",
      confirming: "delete",
      catching: "remove a passkey",
    });
    expect(reduceFlow(again, { type: "back" }).view).toBe("delete");
  });

  it("goes back to where it came from, and forgets what it was for", () => {
    const back = reduceFlow(caught, { type: "back" });
    expect(back).toMatchObject({ view: "delete", confirming: null });
    expect(back.catching).toBe("");
  });

  it("keeps the origin and the reason when the person chooses an emailed code", () => {
    const code = reduceFlow(caught, {
      type: "confirm",
      email: "a@b.test",
      at: 1,
    });
    expect(code).toMatchObject({
      view: "code",
      confirming: "delete",
      catching: "delete account",
      email: "a@b.test",
    });
    expect(reduceFlow(code, { type: "back" }).view).toBe("delete");
  });

  it("leaves the wheel where the section it came from has it", () => {
    expect(poseOf(caught)).toBe("delete");
    expect(angleOf(poseOf(caught))).toBe(60);
    expect(poseOf({ ...initialFlow(), view: "apps" })).toBe("apps");
  });
});

describe("the key slipping", () => {
  it("shows L3 and remembers the section to return to, also from a table or a note", () => {
    const slipped = reduceFlow(
      { ...initialFlow(), view: "devices" },
      { type: "slipped" },
    );
    expect(slipped).toMatchObject({ view: "slipped", resume: "devices" });
    expect(
      reduceFlow({ ...initialFlow(), view: "revisions" }, { type: "slipped" })
        .resume,
    ).toBe("security");
    expect(
      reduceFlow({ ...initialFlow(), view: "note" }, { type: "slipped" })
        .resume,
    ).toBe("apps");
  });

  it("remembers the section a confirmation came from, not the confirmation", () => {
    const code = reduceFlow(
      reduceFlow(
        { ...initialFlow(), view: "security" },
        { type: "catch", what: "add a passkey" },
      ),
      { type: "confirm", email: "a@b.test", at: 1 },
    );
    expect(reduceFlow(code, { type: "slipped" }).resume).toBe("security");
  });

  it("keeps the wheel on the section it was on, and goes back there once signed in again", () => {
    let s = reduceFlow(
      { ...initialFlow(), view: "devices" },
      { type: "slipped" },
    );
    expect(angleOf(poseOf(s))).toBe(30);
    s = reduceFlow(s, { type: "open", view: "methods" });
    expect(s.resume).toBe("devices");
    expect(
      reduceFlow(s, { type: "signed-in", needsUsername: false }).view,
    ).toBe("devices");
  });

  it("forgets the way back when the person leaves instead", () => {
    let s = reduceFlow(
      { ...initialFlow(), view: "devices" },
      { type: "slipped" },
    );
    s = reduceFlow(s, { type: "signed-out" });
    expect(
      reduceFlow(s, { type: "signed-in", needsUsername: false }).view,
    ).toBe("profile");
  });
});

describe("letting go and deleting", () => {
  it("shows L2 with nothing to go back to, and G for a deleted key", () => {
    const released = reduceFlow(
      { ...initialFlow(), view: "profile", resume: "devices" },
      { type: "released" },
    );
    expect(released).toMatchObject({ view: "released", resume: null });
    expect(
      reduceFlow({ ...initialFlow(), view: "delete" }, { type: "gone" }),
    ).toMatchObject({ view: "gone", resume: null });
  });

  it("opens a note from the view that asked, and goes back to that view", () => {
    for (const [from, number] of [
      ["register-key", 1],
      ["apps", 2],
    ] as const) {
      const noted = reduceFlow(
        { ...initialFlow(), view: from },
        { type: "note", number },
      );
      expect(noted).toMatchObject({ view: "note", note: number, noted: from });
      expect(poseOf(noted)).toBe(from);
      expect(reduceFlow(noted, { type: "back" }).view).toBe(from);
    }
    expect(
      reduceFlow({ ...initialFlow(), view: "note" }, { type: "back" }).view,
    ).toBe("apps");
  });

  it("steps back from the table to Security and from the note to Apps", () => {
    expect(BACK.revisions).toBe("security");
    expect(BACK.note).toBe("apps");
    expect(backLabel("revisions")).toBe("Security");
    expect(backLabel("note")).toBe("Apps");
  });
});

describe("confirming it is you", () => {
  const security = { ...initialFlow(), view: "security" as const };
  const asking = reduceFlow(security, {
    type: "confirm",
    email: "a@b.test",
    at: 1,
  });

  it("opens the code step for the person's own address and remembers where it came from", () => {
    expect(asking).toMatchObject({
      view: "code",
      email: "a@b.test",
      digits: "",
      confirming: "security",
    });
  });

  it("returns to where it came from when the code is erased to nothing, or on a step back", () => {
    expect(reduceFlow(asking, { type: "erase" })).toMatchObject({
      view: "security",
      confirming: null,
    });
    expect(reduceFlow(asking, { type: "back" })).toMatchObject({
      view: "security",
      confirming: null,
    });
  });

  it("returns there with the reason when the code is locked", () => {
    const locked = reduceFlow(asking, {
      type: "code-locked",
      text: "Too many tries.",
    });
    expect(locked).toMatchObject({
      view: "security",
      confirming: null,
      say: { kind: "error", text: "Too many tries." },
    });
  });

  it("resumes at the screen it was asked from when the session ends meanwhile", () => {
    const ended = reduceFlow(asking, { type: "expired", text: "Ended." });
    expect(ended.view).toBe("methods");
    expect(ended.resume).toBe("security");
  });

  it("is forgotten as soon as the screen moves on", () => {
    expect(
      reduceFlow(asking, { type: "open", view: "profile" }).confirming,
    ).toBeNull();
    expect(initialFlow().confirming).toBeNull();
  });
});

describe("stepping back", () => {
  it("walks back one step at a time and never past the first", () => {
    for (const [from, to] of Object.entries(BACK)) {
      expect(
        reduceFlow(
          { ...initialFlow(), view: from as PassView },
          { type: "back" },
        ).view,
      ).toBe(to);
    }
    const methods = { ...initialFlow(), view: "methods" as const };
    expect(reduceFlow(methods, { type: "back" }).view).toBe("methods");
  });
});

describe("pageOf", () => {
  it("pages three at a time and clamps a page that emptied", () => {
    expect(pageOf([1, 2, 3, 4, 5, 6, 7], 2)).toEqual({
      rows: [7],
      page: 2,
      pages: 3,
    });
    expect(pageOf([1, 2, 3, 4, 5, 6], 2)).toEqual({
      rows: [4, 5, 6],
      page: 1,
      pages: 2,
    });
    expect(pageOf([], 0)).toEqual({ rows: [], page: 0, pages: 1 });
  });

  it("moves the page within the list and no further", () => {
    const at = { ...initialFlow(), view: "devices" as const };
    const next = reduceFlow(at, { type: "page", step: 1, total: 3 });
    expect(next.page).toBe(1);
    expect(reduceFlow(at, { type: "page", step: -1, total: 3 }).page).toBe(0);
    expect(
      reduceFlow({ ...at, page: 2 }, { type: "page", step: 1, total: 3 }).page,
    ).toBe(2);
  });
});

describe("arriving and signing in", () => {
  it("lands a signed-in visitor without a username on welcome, others on their key", () => {
    expect(
      reduceFlow(initialFlow(), {
        type: "arrived",
        route: "/",
        signedIn: true,
        needsUsername: true,
      }).view,
    ).toBe("welcome");
    expect(
      reduceFlow(initialFlow(), {
        type: "arrived",
        route: "/",
        signedIn: true,
        needsUsername: false,
      }).view,
    ).toBe("profile");
    expect(
      reduceFlow(initialFlow(), {
        type: "arrived",
        route: "/",
        signedIn: false,
        needsUsername: false,
      }).view,
    ).toBe("methods");
    expect(
      reduceFlow(initialFlow(), {
        type: "arrived",
        route: "/reset",
        signedIn: false,
        needsUsername: false,
      }).view,
    ).toBe("reset");
  });

  it("opens the section a key path asked for, or keeps it for after the sign-in", () => {
    const at = (signedIn: boolean) =>
      reduceFlow(initialFlow(), {
        type: "arrived",
        route: "/",
        signedIn,
        needsUsername: false,
        want: "devices",
      });
    expect(at(true)).toMatchObject({ view: "devices", resume: null });
    expect(at(false)).toMatchObject({ view: "methods", resume: "devices" });
    expect(
      reduceFlow(at(false), { type: "signed-in", needsUsername: false }).view,
    ).toBe("devices");
  });

  it("sends a new sign-in to welcome when it needs a username, otherwise to the key", () => {
    const code = { ...initialFlow(), view: "code" as const, digits: "123456" };
    expect(
      reduceFlow(code, { type: "signed-in", needsUsername: true }).view,
    ).toBe("welcome");
    expect(
      reduceFlow(code, { type: "signed-in", needsUsername: false }).view,
    ).toBe("profile");
  });

  it("shows what was sent after a register or a reset link", () => {
    const done = reduceFlow(
      { ...initialFlow(), view: "register-key" },
      { type: "done", text: "Check your inbox." },
    );
    expect(done.view).toBe("sent");
    expect(done.say).toEqual({ kind: "success", text: "Check your inbox." });
  });

  it("returns to the methods when signed out, with nothing left behind", () => {
    const out = reduceFlow(
      { ...initialFlow(), view: "security", page: 2, digits: "12" },
      { type: "signed-out" },
    );
    expect([out.view, out.page, out.digits]).toEqual(["methods", 0, ""]);
  });

  it("opens a view fresh: no old message, no digits, the first page", () => {
    const opened = reduceFlow(
      {
        ...initialFlow(),
        view: "profile",
        say: { kind: "error", text: "x" },
        page: 2,
      },
      { type: "open", view: "devices" },
    );
    expect([opened.view, opened.say, opened.page]).toEqual([
      "devices",
      null,
      0,
    ]);
  });
});

describe("the registry's steps", () => {
  it("step back to where they came from", () => {
    const back = (view: PassView) =>
      reduceFlow({ ...initialFlow(), view }, { type: "back" }).view;
    expect(back("registry")).toBe("registry");
    expect(back("registry-name")).toBe("registry");
    expect(back("registry-trust")).toBe("registry-name");
    expect(back("registry-return")).toBe("registry-trust");
    expect(back("registry-more")).toBe("registry-return");
    expect(back("registry-access")).toBe("registry-more");
    expect(back("registry-who")).toBe("registry-access");
    expect(back("registry-secret")).toBe("registry");
    expect(back("registry-remove")).toBe("registry");
  });

  it("returns to the list, not to a form whose fields are gone, after a session that ended", () => {
    for (const view of [
      "registry-name",
      "registry-trust",
      "registry-return",
      "registry-more",
      "registry-access",
      "registry-who",
    ] as const) {
      let s = reduceFlow(
        { ...initialFlow(), view },
        { type: "expired", text: "x" },
      );
      s = reduceFlow(s, { type: "signed-in", needsUsername: false });
      expect(s.view, view).toBe("registry");
    }
  });

  it("steps back from a page that is gone with one press", () => {
    const after = reduceFlow(
      { ...initialFlow(), view: "devices", page: 2 },
      { type: "page", step: -1, total: 2 },
    );
    expect(after.page).toBe(0);
  });
});

describe("a session that ended", () => {
  const ENDED = "Your session ended. Sign in to go on.";

  it("leads to the sign-in, says why, and returns to the section it left", () => {
    let s = reduceFlow(
      { ...initialFlow(), view: "devices" },
      { type: "expired", text: ENDED },
    );
    expect(s.view).toBe("methods");
    expect(s.say).toEqual({ kind: "error", text: ENDED });
    s = reduceFlow(s, { type: "open", view: "email" });
    s = reduceFlow(s, { type: "signed-in", needsUsername: false });
    expect(s.view).toBe("devices");
    s = reduceFlow(s, { type: "open", view: "methods" });
    expect(
      reduceFlow(s, { type: "signed-in", needsUsername: false }).view,
    ).toBe("profile");
  });

  it("asks for a username first when the account has none, then returns", () => {
    let s = reduceFlow(
      { ...initialFlow(), view: "registry" },
      { type: "expired", text: ENDED },
    );
    s = reduceFlow(s, { type: "signed-in", needsUsername: true });
    expect(s.view).toBe("welcome");
    s = reduceFlow(s, { type: "signed-in", needsUsername: false });
    expect(s.view).toBe("registry");
  });

  it("returns nowhere in particular when the sign-in itself was on show", () => {
    let s = reduceFlow(
      { ...initialFlow(), view: "email" },
      { type: "expired", text: ENDED },
    );
    s = reduceFlow(s, { type: "signed-in", needsUsername: false });
    expect(s.view).toBe("profile");
  });

  it("forgets the way back when the person signs out", () => {
    let s = reduceFlow(
      { ...initialFlow(), view: "devices" },
      { type: "expired", text: ENDED },
    );
    s = reduceFlow(s, { type: "signed-out" });
    s = reduceFlow(s, { type: "signed-in", needsUsername: false });
    expect(s.view).toBe("profile");
  });
});

describe("where a view sits on the drawing", () => {
  const KEY: readonly PassView[] = [
    "profile",
    "profile-name",
    "profile-key",
    "devices",
    "apps",
    "security",
    "delete",
    "revisions",
    "note",
    "registry",
    "registry-name",
    "registry-trust",
    "registry-return",
    "registry-more",
    "registry-access",
    "registry-who",
    "registry-secret",
    "registry-remove",
  ];

  it("frames every view: the key at B, the table and the note at theirs, the code at A2, the hand-off at WHOLE, the sign-in at A", () => {
    for (const view of VIEWS) {
      const expected =
        view === "revisions"
          ? "TABLE"
          : view === "note"
            ? "N"
            : view === "catch"
              ? "LOCK"
              : KEY.includes(view) || view === "offer" || view === "slipped"
                ? "B"
                : view === "code" || view === "locked"
                  ? "A2"
                  : view === "engaged" || view === "released" || view === "gone"
                    ? "WHOLE"
                    : "A";
      expect(framingOf(view), view).toBe(expected);
    }
  });

  it("labels the sign-in's card for the code, the hand-off and the release, and leaves every other view to its detail", () => {
    const said = VIEWS.filter((view) => cardLabel(view) !== undefined);
    expect(said).toEqual(["code", "locked", "engaged", "released", "gone"]);
    expect(cardLabel("code")).toEqual(["DETAIL A", "SCALE 4 : 1"]);
    expect(cardLabel("locked")).toEqual(["DETAIL A", "SCALE 4 : 1"]);
    expect(cardLabel("engaged")).toEqual(["ENGAGED", "HAND-OFF"]);
    expect(cardLabel("released")).toEqual(["RELEASED", "SIGNED OUT"]);
    expect(cardLabel("gone")).toEqual(["RELEASED", "SIGNED OUT"]);
  });

  it("numbers the key's sections 1 to 5 and nothing else", () => {
    expect(
      ["profile", "devices", "apps", "security", "registry"].map((view) =>
        sectionOf(view as PassView),
      ),
    ).toEqual([1, 2, 3, 4, 5]);
    expect(sectionOf("delete")).toBe(4);
    expect(sectionOf("revisions")).toBe(4);
    expect(sectionOf("note")).toBe(3);
    expect(sectionOf("registry-who")).toBe(5);
    expect(sectionOf("registry-secret")).toBe(5);
    for (const view of VIEWS.filter((each) => !KEY.includes(each))) {
      expect(sectionOf(view), view).toBeNull();
    }
  });

  it("rests the wheel 15 degrees a section, and a tooth for each step taken", () => {
    expect(angleOf("devices")).toBe(30);
    expect(angleOf("registry")).toBe(75);
    expect(angleOf("registry-remove")).toBe(75);
    expect(
      (
        [
          "registry-name",
          "registry-trust",
          "registry-return",
          "registry-more",
          "registry-access",
          "registry-who",
          "registry-secret",
        ] as const
      ).map(angleOf),
    ).toEqual([90, 105, 120, 135, 150, 165, 180]);
    expect(angleOf("methods")).toBe(0);
    expect(angleOf("email")).toBe(15);
    expect(angleOf("code")).toBe(30);
    expect(angleOf("register")).toBe(15);
    expect(angleOf("register-key")).toBe(30);
    expect(angleOf("locked")).toBe(30);
    expect(angleOf("engaged")).toBe(45);
    expect(angleOf("passkey")).toBe(0);
  });

  it("racks the sign-in series and names the hub", () => {
    expect(rackOf("methods")).toEqual({ at: 1, of: 3 });
    expect(rackOf("code")).toEqual({ at: 3, of: 3 });
    expect(rackOf("register-key")).toEqual({ at: 2, of: 2 });
    expect(rackOf("devices")).toBeNull();
    expect(hubOf("email")).toEqual({ top: "TOOTH", bottom: "02/03" });
    expect(hubOf("apps")).toEqual({ top: "SECTION", bottom: "03" });
    expect(hubOf("delete")).toEqual({ top: "SECTION", bottom: "DEL?" });
    expect(hubOf("registry")).toEqual({ top: "SECTION", bottom: "05" });
    expect(hubOf("registry-trust")).toEqual({
      top: "SECTION",
      bottom: "02/07",
    });
    expect(hubOf("registry-more")).toEqual({
      top: "SECTION",
      bottom: "04/07",
    });
    expect(hubOf("registry-access")).toEqual({
      top: "SECTION",
      bottom: "05/07",
    });
    expect(hubOf("registry-who")).toEqual({
      top: "SECTION",
      bottom: "06/07",
    });
    expect(hubOf("registry-secret")).toEqual({
      top: "SECTION",
      bottom: "07/07",
    });
    expect(rackOf("registry-trust")).toBeNull();
    expect(hubOf("catch")).toEqual({ top: "SECTION", bottom: "LOCK" });
    expect(hubOf("slipped")).toEqual({ top: "SECTION", bottom: "SLIP" });
    expect(hubOf("released")).toEqual({ top: "STATE", bottom: "RELEASED" });
    expect(hubOf("gone")).toEqual({ top: "STATE", bottom: "GONE" });
    expect(hubOf("sent")).toEqual({ top: "STATE", bottom: "--" });
    expect(hubOf("passkey")).toEqual({ top: "TOOTH", bottom: "…" });
    expect(hubOf("passkey-off")).toEqual({ top: "TOOTH", bottom: "01/03" });
    expect(hubOf("locked")).toEqual({ top: "TOOTH", bottom: "LOCKED" });
    expect(hubOf("engaged")).toEqual({ top: "STATE", bottom: "ENGAGED" });
    expect(hubOf("code", { slipped: true })).toEqual({
      top: "TOOTH",
      bottom: "SLIP",
    });
  });

  it("words the rack's tag for every step of the way in", () => {
    const wiki = {
      client: "Wiki",
      email: "a@b.test",
      via: null,
      away: null,
      held: false,
    } as const;
    expect(rackTag("methods", wiki)).toBe("TOOTH 01 OF 03 · FOR WIKI");
    expect(rackTag("methods", { ...wiki, client: null })).toBe(
      "TOOTH 01 OF 03 · CHOOSE A WAY IN",
    );
    expect(rackTag("email", wiki)).toBe("TOOTH 02 OF 03 · EMAIL A CODE");
    expect(rackTag("code", wiki)).toBe("TOOTH 03 OF 03 · KEY IN THE CODE");
    expect(rackTag("locked", wiki)).toBe("LOCKED OUT · a@b.test");
    expect(rackTag("passkey", wiki)).toBe("PASSKEY · ASKING YOUR DEVICE");
    expect(rackTag("passkey-off", wiki)).toBe("PASSKEY · NOTHING HAPPENED");
    expect(rackTag("engaged", { ...wiki, via: "passkey" })).toBe(
      "PASSKEY · ENGAGED",
    );
    expect(rackTag("engaged", { ...wiki, via: "other" })).toBe("ENGAGED");
    expect(rackTag("devices", wiki)).toBeNull();
  });

  it("names the screen a step back goes to", () => {
    expect(backLabel("email")).toBe("Ways in");
    expect(backLabel("passkey")).toBe("Other ways in");
    expect(backLabel("passkey-off")).toBe("Ways in");
    expect(backLabel("locked")).toBe("Ways in");
    expect(backLabel("code")).toBe("Email");
    expect(backLabel("forgot")).toBe("Password");
    expect(backLabel("register-key")).toBe("Name and email");
    expect(backLabel("delete")).toBe("Security");
    expect(backLabel("registry-name")).toBe("Registry");
    expect(backLabel("registry-trust")).toBe("Name");
    expect(backLabel("registry-return")).toBe("Trust");
    expect(backLabel("registry-more")).toBe("Return");
    expect(backLabel("registry-access")).toBe("More");
    expect(backLabel("registry-who")).toBe("Access");
    expect(backLabel("devices")).toBeNull();
    expect(backLabel("methods")).toBeNull();
  });
});

describe("the sign-in's second half", () => {
  const wiki = {
    client: "Wiki",
    email: "a@b.test",
    via: null,
    away: null,
    held: false,
  } as const;

  it("names the hub while the password is hashed, once per step of the wind", () => {
    expect(hubOf("password", { winding: 1 })).toEqual({
      top: "HASHING",
      bottom: "×1",
    });
    expect(hubOf("register-key", { winding: 3 })).toEqual({
      top: "HASHING",
      bottom: "×3",
    });
    expect(hubOf("password", { winding: 0 })).toEqual({
      top: "TOOTH",
      bottom: "02/02",
    });
  });

  it("names the hub for the new key, the wait, the leave, the hold and the offer", () => {
    expect(hubOf("register")).toEqual({ top: "NEW KEY", bottom: "01/02" });
    expect(hubOf("register-key")).toEqual({ top: "NEW KEY", bottom: "02/02" });
    expect(hubOf("waiting")).toEqual({ top: "WAITING", bottom: "LINK" });
    expect(hubOf("away")).toEqual({ top: "TOOTH", bottom: "AWAY" });
    expect(hubOf("offer")).toEqual({ top: "SECTION", bottom: "+KEY" });
    expect(hubOf("challenge")).toEqual({ top: "HOLD", bottom: "CHECK" });
    expect(hubOf("methods", { held: true })).toEqual({
      top: "HOLD",
      bottom: "CHECK",
    });
  });

  it("words the rack for the password, the new key, the wait, the leave and the hold", () => {
    expect(rackTag("password", wiki)).toBe("TOOTH 02 OF 02 · PASSWORD");
    expect(rackTag("register", wiki)).toBe(
      "NEW KEY · 01 OF 02 · NAME AND EMAIL",
    );
    expect(rackTag("register-key", wiki)).toBe(
      "NEW KEY · 02 OF 02 · CHOOSE A PASSWORD",
    );
    expect(rackTag("waiting", wiki)).toBe("VERIFY EMAIL · WAITING");
    expect(rackTag("away", { ...wiki, away: "google" })).toBe(
      "LEAVING FOR GOOGLE · BACK IN A MOMENT",
    );
    expect(rackTag("away", { ...wiki, away: "github" })).toBe(
      "LEAVING FOR GITHUB · BACK IN A MOMENT",
    );
    expect(rackTag("challenge", wiki)).toBe("HOLD ON · HUMAN CHECK");
    expect(rackTag("methods", { ...wiki, held: true })).toBe(
      "HOLD ON · HUMAN CHECK",
    );
  });

  it("rests the wheel where the figure has it, and frames the offer at B", () => {
    expect(angleOf("waiting")).toBe(30);
    expect(angleOf("away")).toBe(0);
    expect(angleOf("offer")).toBe(15);
    expect(framingOf("offer")).toBe("B");
    expect(sectionOf("offer")).toBeNull();
    expect(rackOf("waiting")).toBeNull();
  });

  it("counts the wind and leaves it with the view", () => {
    const hashing = reduceFlow(
      { ...initialFlow(), view: "password" },
      { type: "wind", count: 2 },
    );
    expect(hashing.winding).toBe(2);
    expect(reduceFlow(hashing, { type: "open", view: "methods" }).winding).toBe(
      0,
    );
    expect(reduceFlow(hashing, { type: "wind", count: 0 }).winding).toBe(0);
  });

  it("keeps the human check held until it is told otherwise, and says so once", () => {
    const state = { ...initialFlow(), view: "methods" as const };
    const held = reduceFlow(state, { type: "held", held: true });
    expect(held.held).toBe(true);
    expect(reduceFlow(held, { type: "held", held: true })).toBe(held);
    expect(reduceFlow(held, { type: "held", held: false }).held).toBe(false);
  });

  it("leaves for a provider with the address it had, and steps back to the ways in", () => {
    const state = {
      ...initialFlow(),
      view: "methods" as const,
      email: "a@b.test",
    };
    const away = reduceFlow(state, { type: "away", provider: "google" });
    expect([away.view, away.away, away.email]).toEqual([
      "away",
      "google",
      "a@b.test",
    ]);
    expect(BACK.away).toBe("methods");
    expect(reduceFlow(away, { type: "back" }).view).toBe("methods");
    expect(reduceFlow(away, { type: "back" }).away).toBeNull();
  });

  it("waits for the link from when it was sent, and goes back to the name and email on a wrong address", () => {
    const waiting = reduceFlow(
      { ...initialFlow(), view: "register-key" },
      { type: "waiting", at: 5 },
    );
    expect([waiting.view, waiting.codeAt]).toEqual(["waiting", 5]);
    const wrong = reduceFlow(waiting, { type: "wrong-address" });
    expect([wrong.view, wrong.wrong]).toEqual(["register", true]);
    expect(reduceFlow(wrong, { type: "open", view: "methods" }).wrong).toBe(
      false,
    );
    expect(reduceFlow(waiting, { type: "back" }).view).toBe("register");
  });

  it("goes on to the password with the address when the link was opened and no session came", () => {
    const next = reduceFlow(
      { ...initialFlow(), view: "waiting", email: "a@b.test" },
      { type: "link-opened" },
    );
    expect([next.view, next.opened, next.email]).toEqual([
      "password",
      true,
      "a@b.test",
    ]);
    expect(reduceFlow(next, { type: "back" }).opened).toBe(false);
  });

  it("offers the passkey with the user's address kept", () => {
    const offered = reduceFlow(
      { ...initialFlow(), view: "code", email: "a@b.test" },
      { type: "offer" },
    );
    expect([offered.view, offered.email]).toEqual(["offer", "a@b.test"]);
  });
});
