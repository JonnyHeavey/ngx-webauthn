/**
 * Conversions between the WebAuthn JSON forms and the browser's native forms.
 *
 * Each function uses the browser's own method where the browser has it, and
 * converts by hand where it does not, so that JSON input works wherever the
 * base WebAuthn API exists.
 */

import { decodeBase64url, encodeBase64url } from './base64url';

/**
 * Turns JSON creation options into native options for
 * `navigator.credentials.create()`. Uses
 * `PublicKeyCredential.parseCreationOptionsFromJSON` where it exists.
 *
 * @throws {TypeError} When a binary field is not base64url; the browser's
 * parser may throw its own error for any field it rejects.
 */
export function parseCreationOptions(
  json: PublicKeyCredentialCreationOptionsJSON
): PublicKeyCredentialCreationOptions {
  if (
    typeof globalThis.PublicKeyCredential?.parseCreationOptionsFromJSON ===
    'function'
  ) {
    return PublicKeyCredential.parseCreationOptionsFromJSON(json);
  }

  const { challenge, user, excludeCredentials, extensions, ...rest } = json;
  return {
    ...(rest as Omit<
      PublicKeyCredentialCreationOptions,
      'challenge' | 'user' | 'excludeCredentials' | 'extensions'
    >),
    challenge: decodeBase64url(challenge),
    user: { ...user, id: decodeBase64url(user.id) },
    ...(excludeCredentials && {
      excludeCredentials: excludeCredentials.map(parseDescriptor),
    }),
    ...(extensions && { extensions: parseExtensions(extensions) }),
  };
}

/**
 * Turns JSON request options into native options for
 * `navigator.credentials.get()`. Uses
 * `PublicKeyCredential.parseRequestOptionsFromJSON` where it exists.
 *
 * @throws {TypeError} When a binary field is not base64url; the browser's
 * parser may throw its own error for any field it rejects.
 */
export function parseRequestOptions(
  json: PublicKeyCredentialRequestOptionsJSON
): PublicKeyCredentialRequestOptions {
  if (
    typeof globalThis.PublicKeyCredential?.parseRequestOptionsFromJSON ===
    'function'
  ) {
    return PublicKeyCredential.parseRequestOptionsFromJSON(json);
  }

  const { challenge, allowCredentials, extensions, ...rest } = json;
  return {
    ...(rest as Omit<
      PublicKeyCredentialRequestOptions,
      'challenge' | 'allowCredentials' | 'extensions'
    >),
    challenge: decodeBase64url(challenge),
    ...(allowCredentials && {
      allowCredentials: allowCredentials.map(parseDescriptor),
    }),
    ...(extensions && { extensions: parseExtensions(extensions) }),
  };
}

function parseDescriptor(
  json: PublicKeyCredentialDescriptorJSON
): PublicKeyCredentialDescriptor {
  return {
    ...json,
    id: decodeBase64url(json.id),
  } as PublicKeyCredentialDescriptor;
}

/** Decodes the binary inputs of the `prf` and `largeBlob` extensions. */
function parseExtensions(
  json: AuthenticationExtensionsClientInputsJSON
): AuthenticationExtensionsClientInputs {
  const { prf, largeBlob, ...rest } = json;
  return {
    ...rest,
    ...(prf && { prf: parsePRFInputs(prf) }),
    ...(largeBlob && { largeBlob: parseLargeBlobInputs(largeBlob) }),
  };
}

function parsePRFInputs(
  json: AuthenticationExtensionsPRFInputsJSON
): AuthenticationExtensionsPRFInputs {
  const { eval: evaluation, evalByCredential, ...rest } = json;
  return {
    ...rest,
    ...(evaluation && { eval: parsePRFValues(evaluation) }),
    ...(evalByCredential && {
      evalByCredential: Object.fromEntries(
        Object.entries(evalByCredential).map(([credentialId, values]) => [
          credentialId,
          parsePRFValues(values),
        ])
      ),
    }),
  };
}

function parsePRFValues(
  json: AuthenticationExtensionsPRFValuesJSON
): AuthenticationExtensionsPRFValues {
  return {
    first: decodeBase64url(json.first),
    ...(json.second !== undefined && { second: decodeBase64url(json.second) }),
  };
}

function parseLargeBlobInputs(
  json: AuthenticationExtensionsLargeBlobInputsJSON
): AuthenticationExtensionsLargeBlobInputs {
  const { write, ...rest } = json;
  return {
    ...rest,
    ...(write !== undefined && { write: decodeBase64url(write) }),
  };
}

/**
 * Turns a credential from `navigator.credentials.create()` into the standard
 * JSON response. Uses `PublicKeyCredential.toJSON()` where it exists and does
 * not throw, and converts by hand otherwise.
 *
 * The DOM lib types `toJSON()` as `RegistrationResponseJSON |
 * AuthenticationResponseJSON`, which does not narrow without a cast. A
 * credential from `create()` always has the registration shape, so the cast
 * stays in this function.
 */
export function toRegistrationJSON(
  credential: PublicKeyCredential
): RegistrationResponseJSON {
  if (typeof credential.toJSON === 'function') {
    try {
      return credential.toJSON() as RegistrationResponseJSON;
    } catch {
      // A browser whose toJSON() fails gets the conversion below.
    }
  }

  const response = credential.response as AuthenticatorAttestationResponse;
  const publicKey = response.getPublicKey();
  return {
    id: credential.id,
    rawId: encodeBase64url(credential.rawId),
    type: credential.type,
    ...(credential.authenticatorAttachment && {
      authenticatorAttachment: credential.authenticatorAttachment,
    }),
    clientExtensionResults: encodeExtensionResults(
      credential.getClientExtensionResults()
    ),
    response: {
      clientDataJSON: encodeBase64url(response.clientDataJSON),
      attestationObject: encodeBase64url(response.attestationObject),
      authenticatorData: encodeBase64url(response.getAuthenticatorData()),
      transports: response.getTransports(),
      publicKeyAlgorithm: response.getPublicKeyAlgorithm(),
      ...(publicKey && { publicKey: encodeBase64url(publicKey) }),
    },
  };
}

/**
 * Turns a credential from `navigator.credentials.get()` into the standard
 * JSON response. Uses `PublicKeyCredential.toJSON()` where it exists and does
 * not throw, and converts by hand otherwise.
 *
 * A credential from `get()` always has the authentication shape, so the cast
 * from the DOM lib's union stays in this function, as in `toRegistrationJSON`.
 */
export function toAuthenticationJSON(
  credential: PublicKeyCredential
): AuthenticationResponseJSON {
  if (typeof credential.toJSON === 'function') {
    try {
      return credential.toJSON() as AuthenticationResponseJSON;
    } catch {
      // A browser whose toJSON() fails gets the conversion below.
    }
  }

  const response = credential.response as AuthenticatorAssertionResponse;
  return {
    id: credential.id,
    rawId: encodeBase64url(credential.rawId),
    type: credential.type,
    ...(credential.authenticatorAttachment && {
      authenticatorAttachment: credential.authenticatorAttachment,
    }),
    clientExtensionResults: encodeExtensionResults(
      credential.getClientExtensionResults()
    ),
    response: {
      clientDataJSON: encodeBase64url(response.clientDataJSON),
      authenticatorData: encodeBase64url(response.authenticatorData),
      signature: encodeBase64url(response.signature),
      ...(response.userHandle && {
        userHandle: encodeBase64url(response.userHandle),
      }),
    },
  };
}

/** Encodes the binary outputs of the `prf` and `largeBlob` extensions. */
function encodeExtensionResults(
  results: AuthenticationExtensionsClientOutputs
): AuthenticationExtensionsClientOutputsJSON {
  const { prf, largeBlob, ...rest } = results;
  return {
    ...rest,
    ...(prf && { prf: encodePRFOutputs(prf) }),
    ...(largeBlob && { largeBlob: encodeLargeBlobOutputs(largeBlob) }),
  };
}

function encodePRFOutputs(
  outputs: AuthenticationExtensionsPRFOutputs
): AuthenticationExtensionsPRFOutputsJSON {
  const { results, ...rest } = outputs;
  return {
    ...rest,
    ...(results && {
      results: {
        first: encodeBase64url(results.first),
        ...(results.second !== undefined && {
          second: encodeBase64url(results.second),
        }),
      },
    }),
  };
}

function encodeLargeBlobOutputs(
  outputs: AuthenticationExtensionsLargeBlobOutputs
): AuthenticationExtensionsLargeBlobOutputsJSON {
  const { blob, ...rest } = outputs;
  return {
    ...rest,
    ...(blob !== undefined && { blob: encodeBase64url(blob) }),
  };
}
