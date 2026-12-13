export type ChallengeRecord =
  | {
      kind: 'registration';
      username: string;
      displayName: string;
      userId: Uint8Array;
    }
  | { kind: 'authentication' };

export type ChallengeKind = ChallengeRecord['kind'];

export interface ChallengeStore {
  issue(challenge: string, record: ChallengeRecord): void;
  /**
   * Removes the challenge and returns its record, or `undefined` when the
   * challenge is unknown, already consumed, expired, or issued for another
   * kind of ceremony. The challenge is gone after the call in every case.
   */
  consume<K extends ChallengeKind>(
    challenge: string,
    kind: K
  ): Extract<ChallengeRecord, { kind: K }> | undefined;
}

export function createChallengeStore(
  ttlMs: number,
  now: () => number = Date.now
): ChallengeStore {
  const entries = new Map<
    string,
    { record: ChallengeRecord; expiresAt: number }
  >();

  return {
    issue(challenge, record) {
      const current = now();
      for (const [key, entry] of entries) {
        if (entry.expiresAt <= current) {
          entries.delete(key);
        }
      }
      entries.set(challenge, { record, expiresAt: current + ttlMs });
    },
    consume(challenge, kind) {
      const entry = entries.get(challenge);
      entries.delete(challenge);
      if (!entry || entry.expiresAt <= now() || entry.record.kind !== kind) {
        return undefined;
      }
      return entry.record as Extract<ChallengeRecord, { kind: typeof kind }>;
    },
  };
}
