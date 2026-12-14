import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  type RegistrationResponseJSON,
  type WebAuthnCredential,
} from '@simplewebauthn/server';
import type { BackendConfig } from './config';

type RelyingParty = Pick<BackendConfig, 'rpName' | 'rpID' | 'origin'>;

/**
 * Reads the challenge a client signed, from its `clientDataJSON`. The store
 * looks the challenge up by this value; the signature check that follows
 * proves the client signed it.
 */
export function readChallenge(response: {
  response: { clientDataJSON: string };
}): string {
  const json = Buffer.from(response.response.clientDataJSON, 'base64url');
  const clientData: unknown = JSON.parse(json.toString('utf8'));
  if (
    typeof clientData !== 'object' ||
    clientData === null ||
    !('challenge' in clientData) ||
    typeof clientData.challenge !== 'string'
  ) {
    throw new Error('clientDataJSON has no challenge');
  }
  return clientData.challenge;
}

export function registrationOptions(
  rp: RelyingParty,
  user: {
    username: string;
    displayName: string;
    userId: Uint8Array;
    credentialIds: string[];
  }
) {
  return generateRegistrationOptions({
    rpName: rp.rpName,
    rpID: rp.rpID,
    userName: user.username,
    userDisplayName: user.displayName,
    userID: user.userId as Uint8Array<ArrayBuffer>,
    attestationType: 'none',
    excludeCredentials: user.credentialIds.map((id) => ({ id })),
    authenticatorSelection: {
      residentKey: 'preferred',
      userVerification: 'preferred',
    },
  });
}

export function verifyRegistration(
  rp: RelyingParty,
  response: RegistrationResponseJSON,
  expectedChallenge: string
) {
  return verifyRegistrationResponse({
    response,
    expectedChallenge,
    expectedOrigin: rp.origin,
    expectedRPID: rp.rpID,
    requireUserVerification: false,
  });
}

export function authenticationOptions(
  rp: RelyingParty,
  credentials: { id: string; transports?: AuthenticatorTransportFuture[] }[]
) {
  return generateAuthenticationOptions({
    rpID: rp.rpID,
    userVerification: 'preferred',
    allowCredentials: credentials.map(({ id, transports }) => ({
      id,
      transports,
    })),
  });
}

export function verifyAuthentication(
  rp: RelyingParty,
  response: AuthenticationResponseJSON,
  expectedChallenge: string,
  credential: WebAuthnCredential
) {
  return verifyAuthenticationResponse({
    response,
    expectedChallenge,
    expectedOrigin: rp.origin,
    expectedRPID: rp.rpID,
    credential,
    requireUserVerification: false,
  });
}
