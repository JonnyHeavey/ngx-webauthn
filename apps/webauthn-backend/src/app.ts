import cors from 'cors';
import express, { type ErrorRequestHandler, type Express } from 'express';
import { createChallengeStore, type ChallengeStore } from './challenge-store';
import type { BackendConfig } from './config';
import {
  createCredentialStore,
  type CredentialStore,
} from './credential-store';
import { createRoutes, HttpError } from './routes';

export interface AppDeps {
  config: BackendConfig;
  challenges?: ChallengeStore;
  credentials?: CredentialStore;
}

export function createApp(deps: AppDeps): Express {
  const { config } = deps;
  const app = express();

  app.use(cors({ origin: config.corsOrigins }));
  app.use(express.json());
  app.use(
    '/api',
    createRoutes({
      config,
      challenges:
        deps.challenges ?? createChallengeStore(config.challengeTtlMs),
      credentials: deps.credentials ?? createCredentialStore(),
    })
  );
  app.use(errorHandler);

  return app;
}

// Express treats a handler as an error handler by its four parameters.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  const status =
    error instanceof HttpError ? error.status : clientStatus(error);
  if (status === undefined) {
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
    return;
  }
  const message = error instanceof Error ? error.message : 'Bad request';
  res
    .status(status)
    .json(
      req.path.endsWith('/verify')
        ? { verified: false, error: message }
        : { error: message }
    );
};

/** Body-parser errors, such as malformed JSON, carry a 4xx `status`. */
function clientStatus(error: unknown): number | undefined {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' && status >= 400 && status < 500
    ? status
    : undefined;
}
