declare const __PASS__: {
  siteName: string;
  issuer: string;
  build: string;
};

interface Window {
  trustedTypes?: {
    createPolicy(
      name: string,
      rules: { createScriptURL(url: string): string },
    ): unknown;
  };
}
