import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/server';
import request from 'supertest';
import { createApp } from './app';
import { createChallengeStore } from './challenge-store';
import type { BackendConfig } from './config';
import {
  createSoftwareAuthenticator,
  type SignOverrides,
} from './testing/software-authenticator';

const config: BackendConfig = {
  host: 'localhost',
  port: 3001,
  rpName: 'Test RP',
  rpID: 'localhost',
  origin: 'http://localhost:4200',
  corsOrigins: ['http://localhost:4200'],
  challengeTtlMs: 60_000,
};

const API = '/api/webauthn';

describe('backend routes', () => {
  let now: number;
  let api: ReturnType<typeof request>;
  let authenticator: ReturnType<typeof createSoftwareAuthenticator>;

  beforeEach(() => {
    now = 1_000_000;
    api = request(
      createApp({
        config,
        challenges: createChallengeStore(config.challengeTtlMs, () => now),
      })
    );
    authenticator = createSoftwareAuthenticator(config);
  });

  async function registrationOptions(username: string) {
    const res = await api
      .post(`${API}/register/options`)
      .send({ username, displayName: 'Ada' });
    expect(res.status).toBe(200);
    return res.body as PublicKeyCredentialCreationOptionsJSON;
  }

  function verifyRegistration(response: RegistrationResponseJSON) {
    return api.post(`${API}/register/verify`).send({ response });
  }

  async function register(username = 'ada') {
    const res = await verifyRegistration(
      authenticator.create(await registrationOptions(username))
    );
    expect(res.status).toBe(200);
  }

  async function authenticationOptions(username?: string) {
    const res = await api
      .post(`${API}/authenticate/options`)
      .send(username ? { username } : {});
    expect(res.status).toBe(200);
    return res.body as PublicKeyCredentialRequestOptionsJSON;
  }

  /** Registers a user and returns the id of the credential it stored. */
  async function registerAndGetId(username: string) {
    const response = authenticator.create(await registrationOptions(username));
    expect((await verifyRegistration(response)).status).toBe(200);
    return response.id;
  }

  function verifyAuthentication(response: AuthenticationResponseJSON) {
    return api.post(`${API}/authenticate/verify`).send({ response });
  }

  async function signIn(overrides?: SignOverrides, username = 'ada') {
    return authenticator.get(await authenticationOptions(username), overrides);
  }

  function expectRejected(res: request.Response, reason: RegExp) {
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      verified: false,
      error: expect.stringMatching(reason),
    });
  }

  const USERNAME_TAKEN =
    'This username already has a passkey. Sign in with it, or register under another username.';

  it('answers GET /api/health', async () => {
    const res = await api.get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  describe('register then sign in', () => {
    it('succeeds and names the user', async () => {
      await register('ada');

      const res = await verifyAuthentication(await signIn());

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ verified: true, username: 'ada' });
    });

    it('succeeds with no username, from the credential id alone', async () => {
      await register('ada');
      const options = await authenticationOptions();

      expect(options.allowCredentials ?? []).toEqual([]);
      const res = await verifyAuthentication(authenticator.get(options));
      expect(res.body).toEqual({ verified: true, username: 'ada' });
    });

    it('succeeds when the response carries no user handle', async () => {
      await register('ada');

      const res = await verifyAuthentication(
        await signIn({ userHandle: null })
      );

      expect(res.body).toEqual({ verified: true, username: 'ada' });
    });

    it('succeeds with the handle of the registration that was verified, not an earlier options call', async () => {
      await registrationOptions('ada');
      const second = await registrationOptions('ada');
      expect(
        (await verifyRegistration(authenticator.create(second))).status
      ).toBe(200);
      const options = await authenticationOptions();

      const response = authenticator.get(options);

      expect(response.response.userHandle).toBe(second.user.id);
      const res = await verifyAuthentication(response);
      expect(res.body).toEqual({ verified: true, username: 'ada' });
    });

    it('accepts a second sign-in with a higher counter', async () => {
      await register();
      await verifyAuthentication(await signIn());

      const res = await verifyAuthentication(await signIn());

      expect(res.status).toBe(200);
    });
  });

  describe('registration options', () => {
    it('carry a random user handle that is not the username', async () => {
      const options = await registrationOptions('ada');

      expect(options.user.name).toBe('ada');
      expect(options.user.id).not.toBe('ada');
      expect(options.user.id).not.toBe(
        Buffer.from('ada').toString('base64url')
      );
      expect(Buffer.from(options.user.id, 'base64url').length).toBe(32);
    });

    it('differ for each user', async () => {
      const first = await registrationOptions('ada');
      await verifyRegistration(authenticator.create(first));
      const other = await registrationOptions('grace');

      expect(other.user.id).not.toBe(first.user.id);
    });

    it('are refused with 409 for a username that already has a passkey', async () => {
      await register('ada');

      const res = await api
        .post(`${API}/register/options`)
        .send({ username: 'ada', displayName: 'Mallory' });

      expect(res.status).toBe(409);
      expect(res.body).toEqual({ error: USERNAME_TAKEN });
    });

    it('require user verification', async () => {
      const options = await registrationOptions('ada');

      expect(options.authenticatorSelection?.userVerification).toBe('required');
    });

    it('need a username', async () => {
      const res = await api.post(`${API}/register/options`).send({});

      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'username is required' });
    });
  });

  describe('authentication options', () => {
    it('list the credentials of a known user', async () => {
      await register('ada');

      const options = await authenticationOptions('ada');

      expect(options.allowCredentials).toHaveLength(1);
    });

    it('list nothing for an unknown user', async () => {
      const options = await authenticationOptions('nobody');

      expect(options.allowCredentials ?? []).toEqual([]);
    });

    it('require user verification', async () => {
      await register('ada');

      const named = await authenticationOptions('ada');
      const discoverable = await authenticationOptions();

      expect(named.userVerification).toBe('required');
      expect(discoverable.userVerification).toBe('required');
    });

    describe('naming a credentialId', () => {
      function optionsFor(body: object) {
        return api.post(`${API}/authenticate/options`).send(body);
      }

      it("list exactly that credential, with its transports, when the username is another user's", async () => {
        await registerAndGetId('ada');
        const graceId = await registerAndGetId('grace');

        const res = await optionsFor({
          username: 'ada',
          credentialId: graceId,
        });

        expect(res.status).toBe(200);
        expect(res.body.allowCredentials).toEqual([
          { id: graceId, type: 'public-key', transports: ['internal'] },
        ]);
      });

      it('list exactly that credential when no username is sent', async () => {
        const adaId = await registerAndGetId('ada');
        await registerAndGetId('grace');

        const res = await optionsFor({ credentialId: adaId });

        expect(res.body.allowCredentials).toEqual([
          { id: adaId, type: 'public-key', transports: ['internal'] },
        ]);
      });

      it('refuse an unknown credential id with 404', async () => {
        await registerAndGetId('ada');

        const res = await optionsFor({
          username: 'ada',
          credentialId: 'bm90LXN0b3JlZA',
        });

        expect(res.status).toBe(404);
        expect(res.body).toEqual({ error: 'Unknown credentialId' });
      });

      it('refuse a credentialId that is not a string with 400', async () => {
        const res = await optionsFor({ credentialId: 7 });

        expect(res.status).toBe(400);
        expect(res.body).toEqual({ error: 'credentialId must be a string' });
      });

      it('let the named credential sign in, whoever the username names', async () => {
        await registerAndGetId('ada');
        const graceId = await registerAndGetId('grace');
        const res = await optionsFor({
          username: 'ada',
          credentialId: graceId,
        });

        const verified = await verifyAuthentication(
          authenticator.get(res.body)
        );

        expect(verified.status).toBe(200);
        expect(verified.body).toEqual({ verified: true, username: 'grace' });
      });
    });
  });

  describe('sign-in rejected with 400 { verified: false }', () => {
    beforeEach(register);

    it('tampered signature', async () => {
      const response = await signIn();
      const signature = Buffer.from(response.response.signature, 'base64url');
      signature[signature.length - 1] ^= 0xff;
      response.response.signature = signature.toString('base64url');

      expectRejected(
        await verifyAuthentication(response),
        /could not be verified/
      );
    });

    it('wrong origin', async () => {
      expectRejected(
        await verifyAuthentication(
          await signIn({ origin: 'https://evil.example' })
        ),
        /origin/
      );
    });

    it('wrong RP id', async () => {
      expectRejected(
        await verifyAuthentication(await signIn({ rpID: 'evil.example' })),
        /RP ID/
      );
    });

    it('user not verified', async () => {
      expectRejected(
        await verifyAuthentication(await signIn({ userVerified: false })),
        /[Uu]ser verification/
      );
    });

    it('replayed challenge', async () => {
      const response = await signIn();
      expect((await verifyAuthentication(response)).status).toBe(200);

      expectRejected(await verifyAuthentication(response), /challenge/);
    });

    it('expired challenge', async () => {
      const response = await signIn();
      now += config.challengeTtlMs;

      expectRejected(await verifyAuthentication(response), /challenge/);
    });

    it('challenge the server never issued', async () => {
      const options = await authenticationOptions('ada');
      const forged = authenticator.get({
        ...options,
        challenge: Buffer.from('forged').toString('base64url'),
      });

      expectRejected(await verifyAuthentication(forged), /challenge/);
    });

    it('unknown credential id', async () => {
      const stranger = createSoftwareAuthenticator(config);
      stranger.create(await registrationOptions('mallory'));

      const res = await verifyAuthentication(
        stranger.get(await authenticationOptions())
      );

      // The demo matches this exact reply: apps/demo/src/app/state/demo.store.ts
      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        verified: false,
        error: 'Unknown credential',
      });
    });

    it('counter that does not advance', async () => {
      expect(
        (await verifyAuthentication(await signIn({ counter: 5 }))).status
      ).toBe(200);

      expectRejected(
        await verifyAuthentication(await signIn({ counter: 5 })),
        /counter/
      );
    });

    it('challenge issued for registration', async () => {
      const options = await registrationOptions('grace');
      const response = authenticator.get({
        challenge: options.challenge,
        rpId: config.rpID,
      });

      expectRejected(await verifyAuthentication(response), /challenge/);
    });

    it('a failed attempt uses up the challenge', async () => {
      const options = await authenticationOptions('ada');
      const tampered = authenticator.get(options, {
        origin: 'https://evil.example',
      });
      await verifyAuthentication(tampered);

      const retry = authenticator.get(options);
      expectRejected(await verifyAuthentication(retry), /challenge/);
    });

    it('user handle of another account', async () => {
      const otherHandle = Buffer.from('another account').toString('base64url');

      expectRejected(
        await verifyAuthentication(await signIn({ userHandle: otherHandle })),
        /User handle/
      );
    });

    it('a body with no response', async () => {
      const res = await api.post(`${API}/authenticate/verify`).send({});

      expectRejected(res, /WebAuthn credential/);
    });
  });

  describe('registration rejected with 400 { verified: false }', () => {
    it('wrong origin', async () => {
      const options = await registrationOptions('ada');

      expectRejected(
        await verifyRegistration(
          authenticator.create(options, { origin: 'https://evil.example' })
        ),
        /origin/
      );
    });

    it('wrong RP id', async () => {
      const options = await registrationOptions('ada');

      expectRejected(
        await verifyRegistration(
          authenticator.create(options, { rpID: 'evil.example' })
        ),
        /RP ID/
      );
    });

    it('user not verified, and stores no credential', async () => {
      const options = await registrationOptions('ada');

      expectRejected(
        await verifyRegistration(
          authenticator.create(options, { userVerified: false })
        ),
        /[Uu]ser verification/
      );
      expect(
        (await authenticationOptions('ada')).allowCredentials ?? []
      ).toEqual([]);
    });

    it('replayed challenge', async () => {
      const response = authenticator.create(await registrationOptions('ada'));
      expect((await verifyRegistration(response)).status).toBe(200);

      expectRejected(await verifyRegistration(response), /challenge/);
    });

    it('expired challenge', async () => {
      const response = authenticator.create(await registrationOptions('ada'));
      now += config.challengeTtlMs;

      expectRejected(await verifyRegistration(response), /challenge/);
    });

    it('challenge issued for authentication', async () => {
      const options = await authenticationOptions();
      const response = authenticator.create({
        ...(await registrationOptions('ada')),
        challenge: options.challenge,
      });

      expectRejected(await verifyRegistration(response), /challenge/);
    });

    it('a registration that does not verify stores no credential', async () => {
      const options = await registrationOptions('ada');
      await verifyRegistration(
        authenticator.create(options, { origin: 'https://evil.example' })
      );

      expect(
        (await authenticationOptions('ada')).allowCredentials ?? []
      ).toEqual([]);
    });

    describe('options issued before the username had an account', () => {
      async function credentialIdsOf(username: string) {
        const options = await authenticationOptions(username);
        return (options.allowCredentials ?? []).map((c) => c.id);
      }

      async function signInWithCredential(credentialId: string) {
        const res = await api
          .post(`${API}/authenticate/options`)
          .send({ credentialId });
        expect(res.status).toBe(200);
        return verifyAuthentication(authenticator.get(res.body));
      }

      function expectUsernameTaken(res: request.Response) {
        expect(res.status).toBe(409);
        expect(res.body).toEqual({ verified: false, error: USERNAME_TAKEN });
      }

      it('the later completion is refused and stores no credential', async () => {
        const first = await registrationOptions('ada');
        const second = await registrationOptions('ada');
        expect(first.user.id).not.toBe(second.user.id);
        const kept = authenticator.create(second);
        expect((await verifyRegistration(kept)).status).toBe(200);

        expectUsernameTaken(
          await verifyRegistration(authenticator.create(first))
        );

        expect(await credentialIdsOf('ada')).toEqual([kept.id]);
      });

      it('two completions sent together: one is accepted, the other refused', async () => {
        const first = authenticator.create(await registrationOptions('ada'));
        const second = authenticator.create(await registrationOptions('ada'));

        const results = await Promise.all([
          verifyRegistration(first),
          verifyRegistration(second),
        ]);

        const accepted = results.filter((res) => res.status === 200);
        const refused = results.filter((res) => res.status !== 200);
        expect(accepted).toHaveLength(1);
        expect(refused).toHaveLength(1);
        expectUsernameTaken(refused[0]);
        const keptId = results[0].status === 200 ? first.id : second.id;
        expect(await credentialIdsOf('ada')).toEqual([keptId]);
        const res = await signInWithCredential(keptId);
        expect(res.body).toEqual({ verified: true, username: 'ada' });
      });

      it('the first completion stays the only passkey and still signs in', async () => {
        const first = await registrationOptions('ada');
        const second = await registrationOptions('ada');
        const kept = authenticator.create(second);
        await verifyRegistration(kept);
        await verifyRegistration(authenticator.create(first));

        expect(await credentialIdsOf('ada')).toEqual([kept.id]);
        const res = await signInWithCredential(kept.id);
        expect(res.body).toEqual({ verified: true, username: 'ada' });
      });
    });

    it('a body with no response', async () => {
      expectRejected(
        await api.post(`${API}/register/verify`).send({}),
        /WebAuthn credential/
      );
    });
  });

  it('answers malformed JSON with 400', async () => {
    const res = await api
      .post(`${API}/register/options`)
      .set('Content-Type', 'application/json')
      .send('{not json');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: expect.any(String) });
  });
});
