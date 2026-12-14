import { buildServer } from './app.ts';
import { openUi } from './open-app.ts';
import { isLoopbackAddress, parseProxyTrust } from './localRequest.ts';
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
Remote access URL: http://<server-IP>:<port> (not http://0.0.0.0).
Behind a reverse proxy: AIDC_TRUST_PROXY=<proxy addresses | loopback>, so that local-only operations stay local.
  The proxy must send X-Forwarded-For (nginx: proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;).`);
  process.exit(0);
}
const port = Number(values.port ?? process.env.PORT ?? 8787);
const host = values.host ?? (values.remote ? '0.0.0.0' : process.env.HOST ?? '127.0.0.1');
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('PORT / --port must be an integer between 1 and 65535.');
  process.exit(1);
}

const app = await buildServer({ logger: true, seed: process.env.AIDC_SEED !== '0' });
try {
  await app.listen({ port, host });
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error;
  // The launchers start this server and open the browser. Run a second time, this console is what the person sees: say
  // what happened and where the running server is, not Node's report of the failed listen.
  await app.close().catch(() => undefined);
  const local = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
  console.error(`Port ${port} is already in use${await isAidcStudio(local, port) ? ' — an AIDC Studio server is already running there' : ''}.\n` +
    `Open http://localhost:${port} in the browser, or start this server on another port: --port <PORT> (or set PORT).`);
  process.exit(1);
}

// What the local-only gates (the folder browser, the storage and AI settings, native rendering) take for the server's own
// browser. Said once, here, where the person who started the server reads it.
const trust = parseProxyTrust();
if (trust.loopback || trust.addresses.size || trust.ranges.length) {
  app.log.info(`reverse proxies trusted (AIDC_TRUST_PROXY=${process.env.AIDC_TRUST_PROXY}): what they forward is this computer's own only for a client they name in X-Forwarded-For as loopback — they must send it`);
} else if (host === '0.0.0.0' || host === '::' || !isLoopbackAddress(host)) {
  app.log.info('a reverse proxy forwards to this server? set AIDC_TRUST_PROXY: without it, every caller it forwards on this host passes as this computer\'s own browser (folder browsing, storage and AI settings, native rendering)');
}

/** Whether what listens at `host:port` is an AIDC Studio server (its health route names it); false when nothing answers in time. */
async function isAidcStudio(host: string, port: number): Promise<boolean> {
  try {
    const response = await fetch(`http://${host}:${port}/api/health`, { signal: AbortSignal.timeout(1500) });
    return response.ok && (await response.json()).name === 'aidc-studio';
  } catch {
    return false;
  }
}

// AIDC_OPEN=1 → standalone app window (Chromium --app, fallback: default browser); AIDC_OPEN=tab → browser tab
if (process.env.AIDC_OPEN === '1' || process.env.AIDC_OPEN === 'tab') {
  openUi(`http://localhost:${port}`, process.env.AIDC_OPEN)?.unref();
}

let shuttingDown = false;
/**
 * How long a request that is in flight when the server is told to stop may take to finish. A save takes milliseconds. A chat
 * stream that is still open, or a long job, holds `app.close()` until it ends — the process then ignored every further signal.
 */
const SHUTDOWN_GRACE_MS = 5_000;
function shutdown(reason: string): void {
  if (shuttingDown) {
    // Asked again while still waiting for what is in flight: stop waiting.
    app.log.warn(`received ${reason} while shutting down — exiting now`);
    process.exit(1);
  }
  shuttingDown = true;
  app.log.info(`received ${reason}, shutting down`);
  const grace = setTimeout(() => {
    app.log.warn(`in-flight requests did not finish within ${SHUTDOWN_GRACE_MS / 1000} s — closing them`);
    app.server.closeAllConnections();
  }, SHUTDOWN_GRACE_MS);
  // it only matters while the process is waiting to close
  grace.unref();
  void app.close().then(() => process.exit(0), error => { app.log.error(error); process.exit(1); });
}
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => shutdown(sig));
// Windows process.kill does not deliver a graceful SIGTERM. The desktop parent uses its private
// Node IPC channel, and a parent crash/disconnect also releases the owned native renderer.
if (process.send) {
  process.on('message', message => { if (message && typeof message === 'object' && 'type' in message && message.type === 'aidc:shutdown') shutdown('desktop shutdown'); });
  process.on('disconnect', () => shutdown('desktop disconnected'));
}
