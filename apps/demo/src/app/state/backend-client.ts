import { Injectable } from '@angular/core';

/** Origin of the demo backend. */
export const BACKEND_URL = 'http://localhost:3001';

/** The backend's reply to a verify call (see `apps/webauthn-backend`). */
export interface VerifyReply {
  verified: boolean;
  error?: string;
  /** Set by the authenticate route: the user it signed in. */
  username?: string;
}

/** The demo backend's health and verify routes. */
@Injectable({ providedIn: 'root' })
export class BackendClient {
  /** Resolves when the backend answers with JSON; rejects when it does not. */
  async health(): Promise<unknown> {
    const reply = await fetch(`${BACKEND_URL}/api/health`);
    return reply.json();
  }

  verifyRegistration(response: RegistrationResponseJSON): Promise<VerifyReply> {
    return this.verify('register', response);
  }

  verifyAuthentication(
    response: AuthenticationResponseJSON
  ): Promise<VerifyReply> {
    return this.verify('authenticate', response);
  }

  private async verify(
    ceremony: 'register' | 'authenticate',
    response: RegistrationResponseJSON | AuthenticationResponseJSON
  ): Promise<VerifyReply> {
    const reply = await fetch(
      `${BACKEND_URL}/api/webauthn/${ceremony}/verify`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ response }),
      }
    );
    return reply.json();
  }
}
