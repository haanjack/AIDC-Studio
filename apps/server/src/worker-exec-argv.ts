/**
 * The Node options a worker thread of the server is started with.
 *
 * A worker loads TypeScript sources: under tsx (development), whose loader this process was started with; as plain JavaScript with
 * the source's file names (a release archive, a Docker image — precompiled with esbuild, no TypeScript tooling shipped), which
 * Node loads as it is. When this process has no TypeScript loader of its own — under Vitest, whose workers would otherwise meet
 * the sources in Node's strip-only mode — and tsx is at hand (it is a dev dependency), the worker is started with it.
 */
export function workerExecArgv(): string[] {
  if (process.execArgv.some((arg) => /tsx|ts-node|strip-types|loader/.test(arg))) return process.execArgv;
  try {
    import.meta.resolve('tsx');
    return [...process.execArgv, '--import', 'tsx'];
  } catch {
    return process.execArgv;
  }
}
