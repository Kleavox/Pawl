import { describe, expect, it } from "vitest";

import {
  accountCredentialSchema,
  accountDeleteRequestSchema,
  loginRequestSchema,
  preloginResponseSchema,
  registerRequestSchema,
  sessionsRevokeRequestSchema,
  usernameSchema,
} from "./index";

const credential = {
  salt: "s".repeat(16),
  authVerifier: "v".repeat(40),
};

describe("Pass protocol v1", () => {
  it("accepts a verifier-only login", () => {
    expect(
      loginRequestSchema.safeParse({
        email: "USER@EXAMPLE.COM",
        authVerifier: "v".repeat(40),
      }).success,
    ).toBe(true);
  });

  it("rejects any raw password field", () => {
    expect(
      loginRequestSchema.safeParse({
        email: "user@example.com",
        authVerifier: "v".repeat(40),
        password: "must-never-reach-pass",
      }).success,
    ).toBe(false);
  });

  it("requires a salt and a verifier, and nothing else, during registration", () => {
    expect(
      registerRequestSchema.safeParse({
        email: "user@example.com",
        username: "pawl_user",
        credential,
      }).success,
    ).toBe(true);
    expect(
      accountCredentialSchema.safeParse({ ...credential, salt: "short" })
        .success,
    ).toBe(false);
    expect(
      accountCredentialSchema.safeParse({ salt: credential.salt }).success,
    ).toBe(false);
  });

  it("refuses a key pair in a credential", () => {
    expect(
      accountCredentialSchema.safeParse({
        ...credential,
        accountPublicKey: "p".repeat(40),
        wrappedPrivateKey: "w".repeat(40),
      }).success,
    ).toBe(false);
    expect(
      registerRequestSchema.safeParse({
        email: "user@example.com",
        username: "pawl_user",
        keys: credential,
      }).success,
    ).toBe(false);
  });
});

describe("usernameSchema", () => {
  it("refuses a username Pawl keeps for its own pages", () => {
    for (const name of ["pawl", "api", "account", "login", "PRIVACY"]) {
      expect(usernameSchema.safeParse(name).success, name).toBe(false);
    }
  });

  it("accepts an ordinary username", () => {
    expect(usernameSchema.safeParse("ada_lovelace").success).toBe(true);
  });
});

describe("the prelogin answer", () => {
  it("is always a salt, never a sign that the address has none", () => {
    expect(
      preloginResponseSchema.safeParse({ salt: "s".repeat(22) }).success,
    ).toBe(true);
    expect(preloginResponseSchema.safeParse({ salt: null }).success).toBe(
      false,
    );
  });
});

describe("deleting an account", () => {
  it("takes the email and the username, and nothing else", () => {
    expect(
      accountDeleteRequestSchema.safeParse({
        confirmEmail: "User@Example.com",
        confirmUsername: " Ada_Lovelace ",
      }),
    ).toMatchObject({
      success: true,
      data: {
        confirmEmail: "user@example.com",
        confirmUsername: "ada_lovelace",
      },
    });
    for (const body of [
      { confirmEmail: "user@example.com" },
      { confirmUsername: "ada" },
      { confirmEmail: "user@example.com", confirmUsername: "" },
      { confirmEmail: "user@example.com", confirmUsername: "ada", force: true },
    ]) {
      expect(accountDeleteRequestSchema.safeParse(body).success).toBe(false);
    }
  });
});

describe("signing out everywhere", () => {
  it("takes no body, or keepCurrent as a boolean, and nothing else", () => {
    expect(sessionsRevokeRequestSchema.safeParse({}).success).toBe(true);
    expect(
      sessionsRevokeRequestSchema.safeParse({ keepCurrent: true }).success,
    ).toBe(true);
    expect(
      sessionsRevokeRequestSchema.safeParse({ keepCurrent: "yes" }).success,
    ).toBe(false);
    expect(
      sessionsRevokeRequestSchema.safeParse({ keepCurrent: true, all: 1 })
        .success,
    ).toBe(false);
  });
});
