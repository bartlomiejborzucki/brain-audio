import { buildApp } from './app.ts';
import { pruneSessions } from './auth/session.ts';
import { loadConfig } from './config.ts';

const config = loadConfig();
const { app, ctx } = await buildApp(config);

await app.listen({ port: config.port, host: config.host });
app.log.info({ music: config.musicDir, config: config.configDir, cache: config.cacheDir }, 'Brain Audio ready');

// Heavy work happens after the server already accepts connections.
pruneSessions(ctx.db);
ctx.backups.schedule();
ctx.scanner.schedule(config.scanIntervalMin);
if (config.scanOnStart) void ctx.scanner.start();

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.log.info(`${signal} received, shutting down`);
    app
      .close()
      .then(() => process.exit(0))
      .catch(() => process.exit(1));
  });
}
