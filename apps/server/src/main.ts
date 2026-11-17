import { buildServer } from './app.ts';
import { openUi } from './open-app.ts';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    remote: { type: 'boolean' },
    host: { type: 'string' },
    port: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
});
if (values.help) {
  console.log(`AIDC Studio server
  npm run server                         localhost only (default)
  npm run server:remote                  all IPv4 interfaces
  npm run server -- --host <IP> --port <PORT>
  sh start.sh [--remote] [--host <IP>] [--port <PORT>]  packaged server

Defaults: HOST=127.0.0.1, PORT=8787. CLI options override environment variables.
Remote access URL: http://<server-IP>:<port> (not http://0.0.0.0).`);
  process.exit(0);
}
const port = Number(values.port ?? process.env.PORT ?? 8787);
const host = values.host ?? (values.remote ? '0.0.0.0' : process.env.HOST ?? '127.0.0.1');
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('PORT / --port must be an integer between 1 and 65535.');
  process.exit(1);
}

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
