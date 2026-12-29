import { ENV } from './config/env.js';
import { createApp } from './app.js';
import { closeDatabase } from './database/client.js';

export function startServer() {
  const app = createApp();
  const server = app.listen(ENV.PORT, ENV.HOST, () => {
    console.log(`HF Studio Express server listening at http://${ENV.HOST}:${ENV.PORT}`);
  });

  const shutdown = () => {
    server.close(() => {
      closeDatabase();
      process.exit(0);
    });
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);

  return server;
}
