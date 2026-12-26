/**
 * The Node options a worker thread of the server is started with.
 *
 * A worker loads TypeScript sources: under tsx (development), whose loader this process was started with; as plain JavaScript with
 * the source's file names (a release archive, a Docker image — precompiled with esbuild, no TypeScript tooling shipped), which
 * Node loads as it is. When this process has no TypeScript loader of its own — under Vitest, whose workers would otherwise meet
 * the sources in Node's strip-only mode — and tsx is at hand (it is a dev dependency), the worker is started with it.
 */
export function workerExecArgv(args = process.execArgv): string[] {
  // Node's test runner can expand execArgv to include process-wide V8
  // settings. Passing those into Worker throws before it can read a job.
  // Keep module resolution and loader options, including their operands.
  const argv: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (/^(?:--(?:import|require|(?:experimental-)?loader|conditions)|-r|-C)(?:=|$)/.test(arg)) {
      argv.push(arg);
      if (!arg.includes('=') && i + 1 < args.length) argv.push(args[++i]);
    } else if (/^--(?:experimental-strip-types|experimental-transform-types|enable-source-maps)$/.test(arg)) {
      argv.push(arg);
    }
  }
  if (argv.some(arg => /tsx|ts-node|strip-types|transform-types|loader/.test(arg))) return argv;
  try {
    import.meta.resolve('tsx');
    return [...argv, '--import', 'tsx'];
  } catch {
    return argv;
  }
}
