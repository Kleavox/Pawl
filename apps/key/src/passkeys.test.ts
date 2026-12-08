import { startAuthentication } from "@simplewebauthn/browser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "./api";
import {
  confirmWithPasskey,
  platformKeyAvailable,
  signInWithPasskey,
} from "./passkeys";

vi.mock("@simplewebauthn/browser", async (actual) => ({
  ...(await actual<typeof import("@simplewebauthn/browser")>()),
  startAuthentication: vi.fn(),
}));

vi.mock("./api", async (actual) => ({
  ...(await actual<typeof import("./api")>()),
  apiFetch: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(startAuthentication).mockReset();
  vi.mocked(apiFetch).mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function stub(available: () => Promise<boolean>): void {
  vi.stubGlobal(
    "PublicKeyCredential",
    Object.assign(function PublicKeyCredential() {}, {
      isUserVerifyingPlatformAuthenticatorAvailable: available,
    }),
  );
}

describe("platformKeyAvailable", () => {
  it("is true when the device reports a user-verifying platform authenticator", async () => {
    stub(() => Promise.resolve(true));
    expect(await platformKeyAvailable()).toBe(true);
  });

  it("is false when it reports none, or cannot say", async () => {
    stub(() => Promise.resolve(false));
    expect(await platformKeyAvailable()).toBe(false);
    stub(() => Promise.reject(new Error("blocked")));
    expect(await platformKeyAvailable()).toBe(false);
  });

  it("is false in a browser that has no passkeys at all", async () => {
    expect(await platformKeyAvailable()).toBe(false);
  });
});

describe("signInWithPasskey", () => {
  const options = { challenge: "c", rpId: "pawl.test" };

  it("asks the browser for its sheet once the options are in, and posts the answer", async () => {
    vi.mocked(apiFetch)
      .mockResolvedValueOnce(options)
      .mockResolvedValueOnce({ authenticated: true });
    vi.mocked(startAuthentication).mockResolvedValue({ id: "k" } as never);
    await expect(signInWithPasskey(true, () => true)).resolves.toEqual({
      authenticated: true,
    });
    expect(startAuthentication).toHaveBeenCalledWith({
      optionsJSON: options,
      useBrowserAutofill: true,
    });
  });

  it("never opens the browser's sheet for a request nobody is waiting for any more, so it cannot abort the one that is", async () => {
    let arrive: (value: unknown) => void = () => undefined;
    vi.mocked(apiFetch).mockReturnValueOnce(
      new Promise((resolve) => {
        arrive = resolve;
      }),
    );
    let waiting = true;
    const stale = signInWithPasskey(true, () => waiting);
    waiting = false;
    arrive(options);
    await expect(stale).rejects.toMatchObject({ name: "AbortError" });
    expect(startAuthentication).not.toHaveBeenCalled();
    expect(apiFetch).toHaveBeenCalledOnce();
  });

  it("does not even ask for options once nobody is waiting, as a retry after the human check would", async () => {
    await expect(signInWithPasskey(true, () => false)).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(apiFetch).not.toHaveBeenCalled();
    expect(startAuthentication).not.toHaveBeenCalled();
  });

  it("does not post an answer for a request nobody is waiting for any more", async () => {
    vi.mocked(apiFetch).mockResolvedValueOnce(options);
    let waiting = true;
    vi.mocked(startAuthentication).mockImplementation(async () => {
      waiting = false;
      return { id: "k" } as never;
    });
    await expect(signInWithPasskey(false, () => waiting)).rejects.toMatchObject(
      { name: "AbortError" },
    );
    expect(apiFetch).toHaveBeenCalledOnce();
  });
});

describe("signInWithPasskey, telling when a passkey was picked", () => {
  const options = { challenge: "c", rpId: "pawl.test" };

  it("tells nobody when the options cannot be fetched", async () => {
    const picked = vi.fn();
    vi.mocked(apiFetch).mockRejectedValueOnce(new Error("options down"));
    await expect(signInWithPasskey(true, () => true, picked)).rejects.toThrow(
      "options down",
    );
    expect(picked).not.toHaveBeenCalled();
  });

  it("tells nobody when the browser cannot run the ceremony or the prompt is cancelled", async () => {
    for (const name of ["NotSupportedError", "NotAllowedError", "AbortError"]) {
      const picked = vi.fn();
      vi.mocked(apiFetch).mockReset().mockResolvedValueOnce(options);
      vi.mocked(startAuthentication).mockRejectedValueOnce(
        Object.assign(new Error(name), { name }),
      );
      await expect(
        signInWithPasskey(true, () => true, picked),
      ).rejects.toMatchObject({ name });
      expect(picked).not.toHaveBeenCalled();
    }
  });

  it("tells once the browser returns an assertion, before the server is asked, and again for nothing after", async () => {
    const seen: string[] = [];
    vi.mocked(apiFetch)
      .mockResolvedValueOnce(options)
      .mockImplementationOnce(async () => {
        seen.push("verify");
        throw new Error("refused");
      });
    vi.mocked(startAuthentication).mockResolvedValue({ id: "k" } as never);
    await expect(
      signInWithPasskey(
        true,
        () => true,
        () => seen.push("picked"),
      ),
    ).rejects.toThrow("refused");
    expect(seen).toEqual(["picked", "verify"]);
  });
});

describe("confirmWithPasskey", () => {
  const options = { challenge: "c", rpId: "pawl.test" };

  it("asks for options, shows the browser's sheet for them, and posts the answer to the confirmation", async () => {
    vi.mocked(apiFetch)
      .mockResolvedValueOnce(options)
      .mockResolvedValueOnce({ ok: true });
    vi.mocked(startAuthentication).mockResolvedValue({ id: "k" } as never);
    await expect(confirmWithPasskey()).resolves.toBeUndefined();
    expect(apiFetch).toHaveBeenNthCalledWith(
      1,
      "/api/confirm/passkey/options",
      { method: "POST", body: "{}" },
    );
    expect(startAuthentication).toHaveBeenCalledWith({ optionsJSON: options });
    expect(apiFetch).toHaveBeenNthCalledWith(2, "/api/confirm/passkey/verify", {
      method: "POST",
      body: JSON.stringify({ response: { id: "k" } }),
    });
  });

  it("posts nothing when the person closes the sheet", async () => {
    vi.mocked(apiFetch).mockResolvedValueOnce(options);
    vi.mocked(startAuthentication).mockRejectedValue(
      new DOMException("closed", "NotAllowedError"),
    );
    await expect(confirmWithPasskey()).rejects.toMatchObject({
      name: "NotAllowedError",
    });
    expect(apiFetch).toHaveBeenCalledOnce();
  });
});
