import { buildServer } from './app.ts';
import { openUi } from './open-app.ts';

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? '0.0.0.0';

const app = await buildServer({ logger: true, seed: process.env.AIDC_SEED !== '0' });
await app.listen({ port, host });

// AIDC_OPEN=1 → standalone app window (Chromium --app, fallback: default browser); AIDC_OPEN=tab → browser tab
if (process.env.AIDC_OPEN === '1' || process.env.AIDC_OPEN === 'tab') {
  openUi(`http://localhost:${port}`, process.env.AIDC_OPEN)?.unref();
}

let shuttingDown = false;
function shutdown(reason: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info(`received ${reason}, shutting down`);
  void app.close().then(() => process.exit(0), error => { app.log.error(error); process.exit(1); });
}
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => shutdown(sig));
// Windows process.kill does not deliver a graceful SIGTERM. The desktop parent uses its private
// Node IPC channel, and a parent crash/disconnect also releases the owned native renderer.
if (process.send) {
  process.on('message', message => { if (message && typeof message === 'object' && 'type' in message && message.type === 'aidc:shutdown') shutdown('desktop shutdown'); });
  process.on('disconnect', () => shutdown('desktop disconnected'));
}
