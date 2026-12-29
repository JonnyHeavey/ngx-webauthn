import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/server';
import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
  type KeyObject,
} from 'node:crypto';

/**
 * A test-only authenticator. It makes an ES256 key pair for each credential
 * and signs real registration and authentication responses, so the backend's
 * verification runs against a valid signature and a tampered one.
 */

export interface CeremonyOverrides {
  /** The origin written into `clientDataJSON`. */
  origin?: string;
  /** The RP id the authenticator hashes into the authenticator data. */
  rpID?: string;
  /** `false` leaves the user-verified (UV) flag clear. */
  userVerified?: boolean;
}

export interface SignOverrides extends CeremonyOverrides {
  /** The signature counter to report instead of the next count. */
  counter?: number;
  /**
   * The user handle to return instead of the credential's own. `null` leaves
   * it out, as an authenticator does for a credential that is not discoverable.
   */
  userHandle?: string | null;
}

interface Credential {
  id: Buffer;
  privateKey: KeyObject;
  counter: number;
  userHandle: string;
}

const FLAG_UP = 0x01;
const FLAG_UV = 0x04;
const FLAG_AT = 0x40;

export function createSoftwareAuthenticator(defaults: {
  origin: string;
  rpID: string;
}) {
  const credentials: Credential[] = [];

  return {
    create(
      options: PublicKeyCredentialCreationOptionsJSON,
      overrides: CeremonyOverrides = {}
    ): RegistrationResponseJSON {
      const { publicKey, privateKey } = generateKeyPairSync('ec', {
        namedCurve: 'P-256',
      });
      const credential: Credential = {
        id: randomBytes(32),
        privateKey,
        counter: 0,
        userHandle: options.user.id,
      };
      credentials.push(credential);

      const jwk = publicKey.export({ format: 'jwk' });
      const coseKey = cborMap([
        [cbor(1), cbor(2)],
        [cbor(3), cbor(-7)],
        [cbor(-1), cbor(1)],
        [cbor(-2), cbor(Buffer.from(jwk.x ?? '', 'base64url'))],
        [cbor(-3), cbor(Buffer.from(jwk.y ?? '', 'base64url'))],
      ]);
      const authData = Buffer.concat([
        rpIdHash(overrides.rpID ?? defaults.rpID),
        Buffer.from([userFlags(overrides.userVerified) | FLAG_AT]),
        counterBytes(0),
        Buffer.alloc(16),
        uint16(credential.id.length),
        credential.id,
        coseKey,
      ]);
      const attestationObject = cborMap([
        [cbor('fmt'), cbor('none')],
        [cbor('attStmt'), cborMap([])],
        [cbor('authData'), cbor(authData)],
      ]);

      return {
        id: credential.id.toString('base64url'),
        rawId: credential.id.toString('base64url'),
        type: 'public-key',
        clientExtensionResults: {},
        response: {
          clientDataJSON: clientData(
            'webauthn.create',
            options.challenge,
            overrides.origin ?? defaults.origin
          ).toString('base64url'),
          attestationObject: attestationObject.toString('base64url'),
          transports: ['internal'],
        },
      };
    },

    get(
      options: PublicKeyCredentialRequestOptionsJSON,
      overrides: SignOverrides = {}
    ): AuthenticationResponseJSON {
      const allowed = options.allowCredentials?.map((c) => c.id) ?? [];
      const credential = credentials.find(
        (c) =>
          allowed.length === 0 || allowed.includes(c.id.toString('base64url'))
      );
      if (!credential) {
        throw new Error(
          'The software authenticator holds no matching credential'
        );
      }
      credential.counter += 1;

      const authData = Buffer.concat([
        rpIdHash(overrides.rpID ?? options.rpId ?? defaults.rpID),
        Buffer.from([userFlags(overrides.userVerified)]),
        counterBytes(overrides.counter ?? credential.counter),
      ]);
      const clientDataJSON = clientData(
        'webauthn.get',
        options.challenge,
        overrides.origin ?? defaults.origin
      );
      const signature = sign(
        'sha256',
        Buffer.concat([authData, sha256(clientDataJSON)]),
        credential.privateKey
      );

      return {
        id: credential.id.toString('base64url'),
        rawId: credential.id.toString('base64url'),
        type: 'public-key',
        clientExtensionResults: {},
        response: {
          clientDataJSON: clientDataJSON.toString('base64url'),
          authenticatorData: authData.toString('base64url'),
          signature: signature.toString('base64url'),
          ...userHandleField(overrides.userHandle, credential.userHandle),
        },
      };
    },
  };
}

/** The user is always present; verified unless a test says otherwise. */
function userFlags(userVerified = true): number {
  return userVerified ? FLAG_UP | FLAG_UV : FLAG_UP;
}

function userHandleField(
  override: string | null | undefined,
  own: string
): { userHandle?: string } {
  const handle = override === undefined ? own : override;
  return handle === null ? {} : { userHandle: handle };
}

function sha256(data: Buffer): Buffer {
  return createHash('sha256').update(data).digest();
}

function rpIdHash(rpID: string): Buffer {
  return sha256(Buffer.from(rpID, 'utf8'));
}

function clientData(type: string, challenge: string, origin: string): Buffer {
  return Buffer.from(
    JSON.stringify({ type, challenge, origin, crossOrigin: false }),
    'utf8'
  );
}

function uint16(value: number): Buffer {
  const buffer = Buffer.alloc(2);
  buffer.writeUInt16BE(value);
  return buffer;
}

function counterBytes(value: number): Buffer {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32BE(value);
  return buffer;
}

type CborValue = number | string | Buffer;

/** Encodes the few CBOR shapes a COSE key and an attestation object use. */
function cborMap(entries: [Buffer, Buffer][]): Buffer {
  return Buffer.concat([head(5, entries.length), ...entries.flat()]);
}

function cbor(value: CborValue): Buffer {
  if (typeof value === 'number') {
    return value >= 0 ? head(0, value) : head(1, -1 - value);
  }
  if (typeof value === 'string') {
    const text = Buffer.from(value, 'utf8');
    return Buffer.concat([head(3, text.length), text]);
  }
  return Buffer.concat([head(2, value.length), value]);
}

function head(majorType: number, length: number): Buffer {
  const major = majorType << 5;
  if (length < 24) {
    return Buffer.from([major | length]);
  }
  if (length < 256) {
    return Buffer.from([major | 24, length]);
  }
  return Buffer.from([major | 25, length >> 8, length & 0xff]);
}
