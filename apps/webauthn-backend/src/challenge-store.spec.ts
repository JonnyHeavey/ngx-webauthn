import { createChallengeStore } from './challenge-store';

describe('challenge-store', () => {
  let now: number;
  const store = () => createChallengeStore(1000, () => now);

  beforeEach(() => {
    now = 1_000_000;
  });

  it('consumes an issued challenge and returns its record', () => {
    const challenges = store();
    challenges.issue('abc', { kind: 'authentication' });

    expect(challenges.consume('abc', 'authentication')).toEqual({
      kind: 'authentication',
    });
  });

  it('fails the second consume of the same challenge', () => {
    const challenges = store();
    challenges.issue('abc', { kind: 'authentication' });
    challenges.consume('abc', 'authentication');

    expect(challenges.consume('abc', 'authentication')).toBeUndefined();
  });

  it('fails an expired challenge', () => {
    const challenges = store();
    challenges.issue('abc', { kind: 'authentication' });
    now += 1000;

    expect(challenges.consume('abc', 'authentication')).toBeUndefined();
  });

  it('accepts a challenge one millisecond before it expires', () => {
    const challenges = store();
    challenges.issue('abc', { kind: 'authentication' });
    now += 999;

    expect(challenges.consume('abc', 'authentication')).toBeDefined();
  });

  it('fails an unknown challenge', () => {
    expect(store().consume('never-issued', 'authentication')).toBeUndefined();
  });

  it('fails a challenge issued for the other kind of ceremony, and burns it', () => {
    const challenges = store();
    challenges.issue('abc', { kind: 'authentication' });

    expect(challenges.consume('abc', 'registration')).toBeUndefined();
    expect(challenges.consume('abc', 'authentication')).toBeUndefined();
  });

  it('drops expired challenges when another is issued', () => {
    const challenges = store();
    challenges.issue('old', { kind: 'authentication' });
    now += 5000;
    challenges.issue('new', { kind: 'authentication' });
    now -= 5000;

    expect(challenges.consume('old', 'authentication')).toBeUndefined();
  });
});
