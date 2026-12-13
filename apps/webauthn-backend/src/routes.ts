import type {
  AuthenticationResponseJSON,
  RegistrationResponseJSON,
  WebAuthnCredential,
} from '@simplewebauthn/server';
import { Router, type Request, type RequestHandler } from 'express';
import { randomBytes } from 'node:crypto';
import type { ChallengeRecord, ChallengeStore } from './challenge-store';
import type { BackendConfig } from './config';
import type { CredentialStore } from './credential-store';
import {
  authenticationOptions,
  readChallenge,
  registrationOptions,
  verifyAuthentication,
  verifyRegistration,
} from './webauthn';

export interface RouteDeps {
  config: BackendConfig;
  challenges: ChallengeStore;
  credentials: CredentialStore;
}

const REJECTED_CHALLENGE = 'Unknown, expired or already used challenge';

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export function createRoutes(deps: RouteDeps): Router {
  const router = Router();
  const { config, challenges, credentials } = deps;

  /** Refuses a registration whose handle is not the one its username's account already holds. */
  function requireAccountHandle(
    record: Extract<ChallengeRecord, { kind: 'registration' }>
  ) {
    const account = credentials.findUser(record.username);
    if (account && !Buffer.from(account.userId).equals(record.userId)) {
      throw new HttpError(
        400,
        'This registration was started before the username had an account. Ask for new registration options.'
      );
    }
  }

  router.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  router.post(
    '/webauthn/register/options',
    handler(async (req, res) => {
      const body = readBody(req);
      const username = readString(body['username'], 'username');
      const displayName =
        typeof body['displayName'] === 'string' && body['displayName']
          ? body['displayName']
          : username;
      const existing = credentials.findUser(username);
      const userId = existing?.userId ?? randomBytes(32);

      const options = await registrationOptions(config, {
        username,
        displayName,
        userId,
        credentialIds: existing?.credentials.map((c) => c.id) ?? [],
      });
      challenges.issue(options.challenge, {
        kind: 'registration',
        username,
        displayName,
        userId,
      });
      res.json(options);
    })
  );

  router.post(
    '/webauthn/register/verify',
    handler(async (req, res) => {
      const response = readResponse<RegistrationResponseJSON>(req);
      const challenge = readChallenge(response);
      const record = challenges.consume(challenge, 'registration');
      if (!record) {
        throw new HttpError(400, REJECTED_CHALLENGE);
      }
      requireAccountHandle(record);
      const result = await verifyRegistration(config, response, challenge);
      if (!result.verified) {
        throw new HttpError(400, 'Registration could not be verified');
      }
      // No await between this check and the write: another registration for
      // the username may have created the account while verification ran.
      requireAccountHandle(record);
      credentials.addCredential(record, result.registrationInfo.credential);
      res.json({ verified: true });
    })
  );

  router.post(
    '/webauthn/authenticate/options',
    handler(async (req, res) => {
      const body = readBody(req);
      const username =
        typeof body['username'] === 'string' ? body['username'] : undefined;
      const credentialId = body['credentialId'];
      if (credentialId !== undefined && typeof credentialId !== 'string') {
        throw new HttpError(400, 'credentialId must be a string');
      }

      let allowed: WebAuthnCredential[];
      if (credentialId === undefined) {
        const user = username ? credentials.findUser(username) : undefined;
        allowed = user?.credentials ?? [];
      } else {
        // A named credential wins over any username in the body.
        const found = credentials.findCredential(credentialId);
        if (!found) {
          throw new HttpError(404, 'Unknown credentialId');
        }
        allowed = [found.credential];
      }

      const options = await authenticationOptions(config, allowed);
      challenges.issue(options.challenge, { kind: 'authentication' });
      res.json(options);
    })
  );

  router.post(
    '/webauthn/authenticate/verify',
    handler(async (req, res) => {
      const response = readResponse<AuthenticationResponseJSON>(req);
      const challenge = readChallenge(response);
      if (!challenges.consume(challenge, 'authentication')) {
        throw new HttpError(400, REJECTED_CHALLENGE);
      }
      const found = credentials.findCredential(response.id);
      if (!found) {
        throw new HttpError(400, 'Unknown credential');
      }
      const { userHandle } = response.response;
      if (
        userHandle !== undefined &&
        !Buffer.from(userHandle, 'base64url').equals(found.user.userId)
      ) {
        throw new HttpError(
          400,
          'User handle does not match the account of the credential'
        );
      }
      const result = await verifyAuthentication(
        config,
        response,
        challenge,
        found.credential
      );
      if (!result.verified) {
        throw new HttpError(400, 'Authentication could not be verified');
      }
      found.credential.counter = result.authenticationInfo.newCounter;
      res.json({ verified: true, username: found.user.username });
    })
  );

  return router;
}

/**
 * Express 4 does not catch rejected promises; this passes them to the error
 * handler. Whatever a verify route throws, including a malformed response
 * body, reaches the client as 400 `{ verified: false }`.
 */
function handler(
  fn: (req: Request, res: Parameters<RequestHandler>[1]) => Promise<void>
): RequestHandler {
  return (req, res, next) => {
    fn(req, res).catch((error: unknown) => {
      if (req.path.endsWith('/verify') && !(error instanceof HttpError)) {
        next(
          new HttpError(
            400,
            error instanceof Error ? error.message : 'Invalid response'
          )
        );
        return;
      }
      next(error);
    });
  };
}

function readBody(req: Request): Record<string, unknown> {
  if (
    typeof req.body !== 'object' ||
    req.body === null ||
    Array.isArray(req.body)
  ) {
    throw new HttpError(400, 'Request body must be a JSON object');
  }
  return req.body as Record<string, unknown>;
}

function readString(value: unknown, name: string): string {
  if (typeof value !== 'string' || value === '') {
    throw new HttpError(400, `${name} is required`);
  }
  return value;
}

function readResponse<
  T extends { id: string; response: { clientDataJSON: string } }
>(req: Request): T {
  const response = readBody(req)['response'];
  if (
    typeof response !== 'object' ||
    response === null ||
    typeof (response as { id?: unknown }).id !== 'string' ||
    typeof (response as { response?: { clientDataJSON?: unknown } }).response
      ?.clientDataJSON !== 'string'
  ) {
    throw new HttpError(
      400,
      'response must be a WebAuthn credential in JSON form'
    );
  }
  return response as T;
}
