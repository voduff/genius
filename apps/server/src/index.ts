import { buildApp } from './app';

const app = await buildApp();
const { port, host, dataDir, production } = app.config;

try {
  await app.listen({ port, host });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
app.log.info(`Genius API listening on http://${host}:${port} (data: ${dataDir}${production ? ', production' : ''})`);
app.supervisor.boot();

let closing = false;
async function shutdown(signal: string) {
  if (closing) return;
  closing = true;
  app.log.info(`${signal} received — stopping bots and shutting down…`);
  const force = setTimeout(() => process.exit(1), 15_000);
  force.unref();
  try {
    await app.close();
  } catch (err) {
    app.log.error(err);
  }
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
