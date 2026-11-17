import {spawn, spawnSync} from 'node:child_process';
import {mkdtemp, rm} from 'node:fs/promises';
import {createServer} from 'node:net';
import {networkInterfaces, tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {expect, it} from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const entry = join(root, 'apps/server/src/main.ts');
const lan = Object.values(networkInterfaces()).flat().find(address => address?.family === 'IPv4' && !address.internal)?.address;
const freePort = () => new Promise<number>((resolve, reject) => {
  const socket = createServer();
  socket.on('error', reject);
  socket.listen(0, '127.0.0.1', () => {
    const port = (socket.address() as {port: number}).port;
    socket.close(() => resolve(port));
  });
});

async function withServer(args: string[], environment: NodeJS.ProcessEnv, check: (port: number, logs: string) => Promise<void>) {
  const temporary = await mkdtemp(join(tmpdir(), 'aidc-listen-'));
  const port = await freePort();
  const env = {...process.env};
  delete env.HOST;
  delete env.PORT;
  const child = spawn(process.execPath, ['--import', 'tsx', entry, ...args, '--port', String(port)], {
    cwd: root,
    env: {...env, ...environment, AIDC_SEED: '0', AIDC_OPEN: '', AIDC_DATA_DIR: join(temporary, 'projects')},
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  child.stdout.on('data', data => {logs += data;});
  child.stderr.on('data', data => {logs += data;});
  const exited = new Promise(resolve => child.once('exit', resolve));
  try {
    let ready = false;
    for (let i = 0; i < 150; i++) {
      if (child.exitCode !== null) throw new Error(`Server exited: ${child.exitCode}\n${logs}`);
      if (logs.includes('Server listening at')) {ready = true; break;}
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    expect(ready, logs).toBe(true);
    const response = await fetch(`http://127.0.0.1:${port}/api/health`);
    expect(response.ok).toBe(true);
    await check(port, logs);
  } finally {
    child.kill('SIGTERM');
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([exited, new Promise(resolve => {timer = setTimeout(resolve, 3000);})]);
    clearTimeout(timer);
    if (child.exitCode === null) {child.kill('SIGKILL'); await exited;}
    await rm(temporary, {recursive: true, force: true});
  }
}

it('serves localhost and refuses the LAN interface by default', async () => {
  await withServer([], {}, async (port, logs) => {
    expect(logs).toContain(`http://127.0.0.1:${port}`);
    if (lan) await expect(fetch(`http://${lan}:${port}/api/health`, {signal: AbortSignal.timeout(2000)})).rejects.toThrow();
  });
});

it.skipIf(!lan)('--remote accepts the LAN interface even when HOST requests localhost', async () => {
  await withServer(['--remote'], {HOST: '127.0.0.1'}, async (port, logs) => {
    expect(logs).toContain(`http://${lan}:${port}`);
    expect((await fetch(`http://${lan}:${port}/api/health`)).ok).toBe(true);
  });
});

it('explicit --host and --port override --remote and the environment', async () => {
  await withServer(['--remote', '--host', '127.0.0.1'], {HOST: '0.0.0.0', PORT: 'invalid'}, async (port, logs) => {
    expect(logs).toContain(`http://127.0.0.1:${port}`);
    if (lan) await expect(fetch(`http://${lan}:${port}/api/health`, {signal: AbortSignal.timeout(2000)})).rejects.toThrow();
  });
});

it('rejects an invalid port before starting a server', () => {
  const result = spawnSync(process.execPath, ['--import', 'tsx', entry, '--port', '70000'], {cwd: root, encoding: 'utf8'});
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('between 1 and 65535');
  expect(result.stdout).not.toContain('Server listening');
});
