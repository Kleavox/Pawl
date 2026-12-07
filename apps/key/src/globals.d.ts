declare const __PASS__: { siteName: string; rootOrigin: string };

interface Window {
  trustedTypes?: {
    createPolicy(
      name: string,
      rules: { createScriptURL(url: string): string },
    ): unknown;
  };
}
