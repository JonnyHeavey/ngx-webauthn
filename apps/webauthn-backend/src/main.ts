import { createApp } from './app';
import { loadConfig } from './config';

const config = loadConfig();
const server = createApp({ config }).listen(config.port, config.host, () => {
  console.log(`WebAuthn demo backend on http://${config.host}:${config.port}`);
  console.log(`  rpID ${config.rpID}, origin ${config.origin}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
