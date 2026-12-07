import { describe, expect, it } from "vitest";

import {
  clearRegisterCookie,
  clearSessionCookie,
  makeDeviceCookie,
  makeRegisterCookie,
  makeSessionCookie,
  makeVerificationCookie,
} from "./cookies";

describe("Pawl's cookies", () => {
  it("keep the session to the one host, which a sibling subdomain can neither read nor set", () => {
    expect(makeSessionCookie("secret")).toBe(
      "__Host-session=secret; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000",
    );
  });

  it("clear the session by the same name and attributes", () => {
    expect(clearSessionCookie()).toBe(
      "__Host-session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0",
    );
  });

  it("keep the verification proof to the one host that checked the person", () => {
    expect(makeVerificationCookie("token", 600)).toBe(
      "__Host-verified=token; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600",
    );
  });

  it("keep the device and the registration to the one host, too", () => {
    expect(makeDeviceCookie("device")).toBe(
      "__Host-device=device; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000",
    );
    expect(makeRegisterCookie("claim", 900)).toBe(
      "__Host-register=claim; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=900",
    );
    expect(clearRegisterCookie()).toBe(
      "__Host-register=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0",
    );
  });

  it("all carry the __Host- prefix and no Domain, so no cookie of Pawl's reaches another host", () => {
    for (const cookie of [
      makeSessionCookie("t"),
      clearSessionCookie(),
      makeVerificationCookie("t", 1),
      makeDeviceCookie("t"),
      makeRegisterCookie("t", 1),
      clearRegisterCookie(),
    ]) {
      expect(cookie).toMatch(/^__Host-[a-z]+=/u);
      expect(cookie).not.toContain("Domain=");
      expect(cookie).toContain("; Path=/;");
      expect(cookie).toContain("; Secure;");
    }
  });
});
