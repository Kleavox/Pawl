import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
  type KeyObject,
} from "node:crypto";

import type {
  AuthenticationResponseJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/server";

export type Algorithm = "ES256" | "ES384" | "EdDSA" | "RS256";

export interface CeremonyOptions {
  origin: string;
  rpId: string;
  userVerified?: boolean;
  counter?: number;
}

export interface Authenticator {
  readonly credentialId: string;
  readonly aaguid: string;
  register: (
    options: { challenge: string },
    ceremony: CeremonyOptions,
  ) => RegistrationResponseJSON;
  assert: (
    options: { challenge: string },
    ceremony: CeremonyOptions & { userHandle?: string | null },
  ) => AuthenticationResponseJSON;
}

type Cbor = number | string | Buffer | Map<number | string, Cbor>;

const FLAG_UP = 0x01;
const FLAG_UV = 0x04;
const FLAG_AT = 0x40;

const b64 = (value: Buffer | Uint8Array | string): string =>
  Buffer.from(value as Uint8Array).toString("base64url");

function head(major: number, length: number): Buffer {
  if (length < 24) return Buffer.from([(major << 5) | length]);
  if (length < 256) return Buffer.from([(major << 5) | 24, length]);
  return Buffer.from([(major << 5) | 25, length >> 8, length & 255]);
}

function cbor(value: Cbor): Buffer {
  if (typeof value === "number") {
    return value >= 0 ? head(0, value) : head(1, -1 - value);
  }
  if (typeof value === "string") {
    const text = Buffer.from(value, "utf8");
    return Buffer.concat([head(3, text.length), text]);
  }
  if (value instanceof Map) {
    return Buffer.concat([
      head(5, value.size),
      ...[...value].flatMap(([key, entry]) => [cbor(key), cbor(entry)]),
    ]);
  }
  return Buffer.concat([head(2, value.length), value]);
}

function coseKey(algorithm: Algorithm, publicKey: KeyObject): Buffer {
  const jwk = publicKey.export({ format: "jwk" });
  const bytes = (field: string | undefined): Buffer =>
    Buffer.from(field ?? "", "base64url");
  if (algorithm === "ES256") {
    return cbor(
      new Map<number, Cbor>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, bytes(jwk.x)],
        [-3, bytes(jwk.y)],
      ]),
    );
  }
  if (algorithm === "ES384") {
    return cbor(
      new Map<number, Cbor>([
        [1, 2],
        [3, -35],
        [-1, 2],
        [-2, bytes(jwk.x)],
        [-3, bytes(jwk.y)],
      ]),
    );
  }
  if (algorithm === "EdDSA") {
    return cbor(
      new Map<number, Cbor>([
        [1, 1],
        [3, -8],
        [-1, 6],
        [-2, bytes(jwk.x)],
      ]),
    );
  }
  return cbor(
    new Map<number, Cbor>([
      [1, 3],
      [3, -257],
      [-1, bytes(jwk.n)],
      [-2, bytes(jwk.e)],
    ]),
  );
}

function keyPair(algorithm: Algorithm) {
  if (algorithm === "ES256") {
    return generateKeyPairSync("ec", { namedCurve: "P-256" });
  }
  if (algorithm === "ES384") {
    return generateKeyPairSync("ec", { namedCurve: "P-384" });
  }
  if (algorithm === "EdDSA") return generateKeyPairSync("ed25519");
  return generateKeyPairSync("rsa", { modulusLength: 2048 });
}

function signature(
  algorithm: Algorithm,
  privateKey: KeyObject,
  data: Buffer,
): Buffer {
  if (algorithm === "ES256") {
    return sign("sha256", data, { key: privateKey, dsaEncoding: "der" });
  }
  if (algorithm === "ES384") {
    return sign("sha384", data, { key: privateKey, dsaEncoding: "der" });
  }
  if (algorithm === "EdDSA") return sign(null, data, privateKey);
  return sign("sha256", data, privateKey);
}

function uuidBytes(uuid: string): Buffer {
  return Buffer.from(uuid.replaceAll("-", ""), "hex");
}

export function softwareAuthenticator(
  algorithm: Algorithm = "ES256",
  aaguid = "00000000-0000-0000-0000-000000000000",
): Authenticator {
  const { publicKey, privateKey } = keyPair(algorithm);
  const credentialId = randomBytes(32);
  const cose = coseKey(algorithm, publicKey);

  const authData = (
    rpId: string,
    flags: number,
    counter: number,
    attested: boolean,
  ): Buffer => {
    const counterBytes = Buffer.alloc(4);
    counterBytes.writeUInt32BE(counter);
    const base = Buffer.concat([
      createHash("sha256").update(rpId).digest(),
      Buffer.from([flags]),
      counterBytes,
    ]);
    if (!attested) return base;
    const length = Buffer.alloc(2);
    length.writeUInt16BE(credentialId.length);
    return Buffer.concat([base, uuidBytes(aaguid), length, credentialId, cose]);
  };

  const flagsFor = (userVerified: boolean | undefined, extra = 0): number =>
    FLAG_UP | (userVerified === false ? 0 : FLAG_UV) | extra;

  return {
    credentialId: b64(credentialId),
    aaguid,
    register(options, ceremony) {
      const clientData = Buffer.from(
        JSON.stringify({
          type: "webauthn.create",
          challenge: options.challenge,
          origin: ceremony.origin,
          crossOrigin: false,
        }),
      );
      const data = authData(
        ceremony.rpId,
        flagsFor(ceremony.userVerified, FLAG_AT),
        ceremony.counter ?? 0,
        true,
      );
      const attestation = cbor(
        new Map<string, Cbor>([
          ["fmt", "none"],
          ["attStmt", new Map()],
          ["authData", data],
        ]),
      );
      return {
        id: b64(credentialId),
        rawId: b64(credentialId),
        type: "public-key",
        authenticatorAttachment: "platform",
        clientExtensionResults: {},
        response: {
          clientDataJSON: b64(clientData),
          attestationObject: b64(attestation),
          transports: ["internal", "hybrid"],
        },
      };
    },
    assert(options, ceremony) {
      const clientData = Buffer.from(
        JSON.stringify({
          type: "webauthn.get",
          challenge: options.challenge,
          origin: ceremony.origin,
          crossOrigin: false,
        }),
      );
      const data = authData(
        ceremony.rpId,
        flagsFor(ceremony.userVerified),
        ceremony.counter ?? 0,
        false,
      );
      const signed = Buffer.concat([
        data,
        createHash("sha256").update(clientData).digest(),
      ]);
      return {
        id: b64(credentialId),
        rawId: b64(credentialId),
        type: "public-key",
        authenticatorAttachment: "platform",
        clientExtensionResults: {},
        response: {
          clientDataJSON: b64(clientData),
          authenticatorData: b64(data),
          signature: b64(signature(algorithm, privateKey, signed)),
          ...(ceremony.userHandle ? { userHandle: ceremony.userHandle } : {}),
        },
      };
    },
  };
}
