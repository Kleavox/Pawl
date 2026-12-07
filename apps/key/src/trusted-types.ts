const TURNSTILE_API = "https://challenges.cloudflare.com/turnstile/v0/api.js";

export function allowTurnstileScript(): void {
  try {
    window.trustedTypes?.createPolicy("default", {
      createScriptURL: (url) => {
        if (url !== TURNSTILE_API && !url.startsWith(`${TURNSTILE_API}?`)) {
          throw new TypeError(`Script URL refused: ${url}`);
        }
        return url;
      },
    });
  } catch (cause) {
    console.error("[trusted types]", cause);
  }
}
