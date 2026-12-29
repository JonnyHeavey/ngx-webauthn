/**
 * Builds native browser options from a preset config.
 *
 * Every field resolves in one order: the per-call value, then the preset, then
 * the service default. Pure functions: the result depends only on the
 * arguments, and no argument is changed. Validation failures throw
 * `InvalidOptionsError`.
 */

import { copyToArrayBuffer, decodeBase64url } from '../ceremony/base64url';
import { InvalidOptionsError } from '../errors/webauthn.errors';
import type { AuthenticateConfig, RegisterConfig } from '../model';
import type { WebAuthnConfig } from '../model/service-config';
import {
  DEFAULT_PUB_KEY_CRED_PARAMS,
  PRESET_MAP,
  type PresetName,
} from '../presets/webauthn.presets';

const FALLBACK_TIMEOUT = 60000;
const FALLBACK_ATTESTATION: AttestationConveyancePreference = 'none';

type Preset = (typeof PRESET_MAP)[PresetName];

/**
 * Turns a `RegisterConfig` into `PublicKeyCredentialCreationOptions`.
 *
 * @throws {InvalidOptionsError} When the config is incomplete or malformed,
 * including a `userId` or `challenge` that is empty or decodes to no bytes.
 */
export function buildRegistrationOptions(
  config: RegisterConfig,
  webAuthnConfig: WebAuthnConfig
): PublicKeyCredentialCreationOptions {
  if (!config.username || typeof config.username !== 'string') {
    throw new InvalidOptionsError('RegisterConfig must have a username');
  }
  const userId = requireUserId(config.userId);
  const challenge = requireChallenge(config.challenge);
  const preset = resolvePreset(config.preset);

  const authenticatorSelection = resolveAuthenticatorSelection(
    config.authenticatorSelection,
    preset,
    webAuthnConfig.defaultAuthenticatorSelection
  );

  const options: PublicKeyCredentialCreationOptions = {
    rp: config.rp || webAuthnConfig.relyingParty,
    user: {
      id: userId,
      name: config.username,
      displayName: config.displayName || config.username,
    },
    challenge,
    pubKeyCredParams: copyAlgorithms(
      config.pubKeyCredParams ??
        preset?.pubKeyCredParams ??
        webAuthnConfig.defaultAlgorithms ??
        DEFAULT_PUB_KEY_CRED_PARAMS
    ),
    timeout:
      config.timeout ?? webAuthnConfig.defaultTimeout ?? FALLBACK_TIMEOUT,
    attestation:
      config.attestation ??
      webAuthnConfig.defaultAttestation ??
      FALLBACK_ATTESTATION,
    excludeCredentials: toDescriptors(
      config.excludeCredentials,
      'excludeCredentials'
    ),
  };
  if (authenticatorSelection) {
    options.authenticatorSelection = authenticatorSelection;
  }
  if (config.extensions !== undefined) {
    options.extensions = config.extensions;
  }
  return options;
}

/**
 * Turns an `AuthenticateConfig` into `PublicKeyCredentialRequestOptions`.
 *
 * @throws {InvalidOptionsError} When the config is incomplete or malformed,
 * including a `challenge` that is empty or decodes to no bytes.
 */
export function buildAuthenticationOptions(
  config: AuthenticateConfig,
  webAuthnConfig: WebAuthnConfig
): PublicKeyCredentialRequestOptions {
  const challenge = requireChallenge(config.challenge);
  const preset = resolvePreset(config.preset);

  const options: PublicKeyCredentialRequestOptions = {
    challenge,
    timeout:
      config.timeout ?? webAuthnConfig.defaultTimeout ?? FALLBACK_TIMEOUT,
    allowCredentials: toDescriptors(
      config.allowCredentials,
      'allowCredentials'
    ),
  };
  const userVerification =
    config.userVerification ??
    preset?.authenticatorSelection.userVerification ??
    webAuthnConfig.defaultAuthenticatorSelection?.userVerification;
  if (userVerification !== undefined) {
    options.userVerification = userVerification;
  }
  if (webAuthnConfig.relyingParty.id !== undefined) {
    options.rpId = webAuthnConfig.relyingParty.id;
  }
  if (config.extensions !== undefined) {
    options.extensions = config.extensions;
  }
  return options;
}

function resolvePreset(name: PresetName | undefined): Preset | undefined {
  if (name === undefined) {
    return undefined;
  }
  if (!Object.hasOwn(PRESET_MAP, name)) {
    throw new InvalidOptionsError(
      `Unknown preset "${name}". Valid presets are: ${Object.keys(
        PRESET_MAP
      ).join(', ')}`
    );
  }
  return PRESET_MAP[name];
}

function resolveAuthenticatorSelection(
  perCall: AuthenticatorSelectionCriteria | undefined,
  preset: Preset | undefined,
  serviceDefault: AuthenticatorSelectionCriteria | undefined
): AuthenticatorSelectionCriteria | undefined {
  if (!serviceDefault && !preset && !perCall) {
    return undefined;
  }
  // Merged field by field into a fresh object, so that no call writes into a
  // preset or a default.
  return {
    ...definedFields(serviceDefault),
    ...definedFields(preset?.authenticatorSelection),
    ...definedFields(perCall),
  };
}

function definedFields<T extends object>(value: T | undefined): Partial<T> {
  return Object.fromEntries(
    Object.entries(value ?? {}).filter(([, field]) => field !== undefined)
  ) as Partial<T>;
}

function requireChallenge(
  challenge: Base64URLString | BufferSource | undefined
): ArrayBuffer {
  const buffer = challenge ? toBuffer(challenge, 'challenge') : undefined;
  if (!buffer || buffer.byteLength === 0) {
    throw new InvalidOptionsError(
      'A challenge is required. The server must generate it; ' +
        'use registerRemote() or authenticateRemote() to fetch server options.'
    );
  }
  return buffer;
}

function requireUserId(
  userId: Base64URLString | BufferSource | undefined
): ArrayBuffer {
  const id = userId ? toBuffer(userId, 'userId') : undefined;
  if (!id || id.byteLength === 0) {
    throw new InvalidOptionsError(
      'RegisterConfig must have a userId. Use a random handle that your ' +
        'server generates and stores; never the username or other ' +
        'personal data.'
    );
  }
  return id;
}

function toDescriptors(
  credentials: PublicKeyCredentialDescriptor[] | Base64URLString[] | undefined,
  field: string
): PublicKeyCredentialDescriptor[] | undefined {
  if (!credentials || credentials.length === 0) {
    return undefined;
  }
  return credentials.map((credential) =>
    typeof credential === 'string'
      ? { type: 'public-key', id: toBuffer(credential, field) }
      : credential
  );
}

function toBuffer(
  value: Base64URLString | BufferSource,
  field: string
): ArrayBuffer {
  if (typeof value !== 'string') {
    return copyToArrayBuffer(value);
  }
  try {
    return decodeBase64url(value);
  } catch (error) {
    throw new InvalidOptionsError(
      `${field} must be a base64url string or a BufferSource`,
      error as Error
    );
  }
}

function copyAlgorithms(
  algorithms: readonly PublicKeyCredentialParameters[]
): PublicKeyCredentialParameters[] {
  return algorithms.map((algorithm) => ({ ...algorithm }));
}
