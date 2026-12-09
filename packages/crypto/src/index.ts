import { decodeBase64Url, encodeBase64Url } from "./tokens";

export * from "./tokens";

interface CryptoModule {
  default: (input?: {
    module_or_path: WebAssembly.Module | BufferSource;
  }) => Promise<unknown>;
  derive_key: (password: string, salt: Uint8Array) => Uint8Array<ArrayBuffer>;
}

let modulePromise: Promise<CryptoModule> | undefined;

export async function initCrypto(
  wasm?: WebAssembly.Module | BufferSource,
): Promise<void> {
  if (modulePromise) {
    await modulePromise;
    return;
  }

  modulePromise = import("../pkg/crypto.js").then(async (module) => {
    await module.default(wasm ? { module_or_path: wasm } : undefined);
    return module as unknown as CryptoModule;
  });
  try {
    await modulePromise;
  } catch (error) {
    modulePromise = undefined;
    throw error;
  }
}

async function loadCrypto(): Promise<CryptoModule> {
  if (!modulePromise) {
    await initCrypto();
  }
  return modulePromise!;
}

export function withInitCrypto<F extends (...args: never[]) => unknown>(
  wasm: WebAssembly.Module | BufferSource,
  app: { fetch: F },
): F {
  const handler = async (...args: Parameters<F>) => {
    await initCrypto(wasm);
    return app.fetch(...args);
  };
  return handler as unknown as F;
}

const HKDF_AUTH_INFO = new TextEncoder().encode("pawl/auth/v1");
const PASSWORD_SALT_BYTES = 16;

export interface PasswordCredential {
  salt: string;
  authVerifier: string;
}

export async function deriveAuthVerifier(
  password: string,
  salt: string,
): Promise<string> {
  const module = await loadCrypto();
  const stretched = module.derive_key(password, decodeBase64Url(salt));
  const base = await crypto.subtle.importKey("raw", stretched, "HKDF", false, [
    "deriveBits",
  ]);
  const bits = await crypto.subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new Uint8Array(0),
      info: HKDF_AUTH_INFO,
    },
    base,
    256,
  );
  return encodeBase64Url(new Uint8Array(bits));
}

export async function createPasswordCredential(
  password: string,
): Promise<PasswordCredential> {
  const salt = encodeBase64Url(
    crypto.getRandomValues(new Uint8Array(PASSWORD_SALT_BYTES)),
  );
  return { salt, authVerifier: await deriveAuthVerifier(password, salt) };
}
