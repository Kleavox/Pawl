import { test as base } from "@playwright/test";

export interface Authenticator {
  credentials: () => Promise<
    { credentialId: string; rpId?: string; signCount: number }[]
  >;
  signCount: () => Promise<number>;
}

export const test = base.extend<{ authenticator: Authenticator }>({
  authenticator: async ({ page, context }, use) => {
    const cdp = await context.newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    const { authenticatorId } = await cdp.send(
      "WebAuthn.addVirtualAuthenticator",
      {
        options: {
          protocol: "ctap2",
          transport: "internal",
          hasResidentKey: true,
          hasUserVerification: true,
          isUserVerified: true,
        },
      },
    );
    const held = async () =>
      (await cdp.send("WebAuthn.getCredentials", { authenticatorId }))
        .credentials;
    await use({
      credentials: held,
      signCount: async () =>
        (await held()).reduce((sum, each) => sum + each.signCount, 0),
    });
    await cdp
      .send("WebAuthn.removeVirtualAuthenticator", { authenticatorId })
      .catch(() => undefined);
    await cdp.send("WebAuthn.disable").catch(() => undefined);
  },
});
