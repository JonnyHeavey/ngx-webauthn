import type { WebAuthnCredential } from '@simplewebauthn/server';

export interface StoredUser {
  username: string;
  displayName: string;
  /** The random user handle; it is not the username. */
  userId: Uint8Array;
  credentials: WebAuthnCredential[];
}

export interface CredentialStore {
  findUser(username: string): StoredUser | undefined;
  /** Adds a credential, creating the user on first use. */
  addCredential(
    user: Pick<StoredUser, 'username' | 'displayName' | 'userId'>,
    credential: WebAuthnCredential
  ): void;
  findCredential(
    credentialId: string
  ): { user: StoredUser; credential: WebAuthnCredential } | undefined;
}

export function createCredentialStore(): CredentialStore {
  const users = new Map<string, StoredUser>();

  return {
    findUser: (username) => users.get(username),
    addCredential(user, credential) {
      if (this.findCredential(credential.id)) {
        throw new Error('Credential id is already registered');
      }
      const stored = users.get(user.username) ?? { ...user, credentials: [] };
      stored.credentials.push(credential);
      users.set(user.username, stored);
    },
    findCredential(credentialId) {
      for (const user of users.values()) {
        const credential = user.credentials.find((c) => c.id === credentialId);
        if (credential) {
          return { user, credential };
        }
      }
      return undefined;
    },
  };
}
