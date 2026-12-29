export interface BackendConfig {
  host: string;
  port: number;
  rpName: string;
  rpID: string;
  /** The one origin whose pages may complete a ceremony. */
  origin: string;
  /** Origins that may call the API from a browser. */
  corsOrigins: string[];
  challengeTtlMs: number;
}

type Environment = Record<string, string | undefined>;

export function loadConfig(env: Environment = process.env): BackendConfig {
  const origin = env['ORIGIN'] ?? 'http://localhost:4200';
  return {
    host: env['HOST'] ?? 'localhost',
    port: readNumber(env, 'PORT', 3001),
    rpName: env['RP_NAME'] ?? 'WebAuthn Demo',
    rpID: env['RP_ID'] ?? 'localhost',
    origin,
    corsOrigins: env['CORS_ORIGINS']?.split(',').map((o) => o.trim()) ?? [
      origin,
    ],
    challengeTtlMs: readNumber(env, 'CHALLENGE_TTL_MS', 5 * 60 * 1000),
  };
}

function readNumber(env: Environment, name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined) {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer, got "${raw}"`);
  }
  return value;
}
