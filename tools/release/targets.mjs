/** Resolve release targets before the build is allowed to clear its staging folder. */
export function releaseTargets(args, host = process.platform) {
  let platform = 'all', edition = 'all', only, arch;
  const flags = new Set();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (['--platform', '--edition', '--only', '--arch'].includes(arg)) {
      if (flags.has(arg)) throw new Error(`Duplicate option: ${arg}`);
      flags.add(arg);
      const value = args[++i];
      if (!value || value.startsWith('--')) throw new Error(`Missing value for ${arg}`);
      if (arg === '--platform') platform = value;
      else if (arg === '--edition') edition = value;
      else if (arg === '--arch') arch = value;
      else only = value;
    } else if (['--skip-build', '--require-installers', '--dry-run', '--help'].includes(arg)) {
      flags.add(arg);
    } else throw new Error(`Unknown option: ${arg}`);
  }
  if (only) {
    if (flags.has('--platform') || flags.has('--edition')) throw new Error('--only cannot be combined with --platform or --edition');
    // Preserve the old edition filters; new callers should use the explicit options.
    if (only === 'win' || only === 'linux') { platform = only; edition = 'server'; }
    else if (only === 'desktop') edition = 'desktop';
    else throw new Error(`Unknown --only value: ${only}`);
  }
  if (!['all', 'win', 'linux', 'mac'].includes(platform)) throw new Error(`Unknown platform: ${platform}`);
  if (!['all', 'server', 'desktop'].includes(edition)) throw new Error(`Unknown edition: ${edition}`);
  const platforms = platform === 'all' ? ['win', 'linux'] : [platform];
  const editions = edition === 'all' ? ['server', 'desktop'] : [edition];
  if (arch && (!['x64', 'arm64'].includes(arch) || platform !== 'mac' || !editions.includes('desktop'))) {
    throw new Error('--arch x64|arm64 requires a mac desktop target');
  }
  const requireInstallers = flags.has('--require-installers');
  if (requireInstallers && (host !== 'win32' || !platforms.includes('win'))) {
    throw new Error('--require-installers needs a Windows host and the win target');
  }
  if (platform === 'mac' && host !== 'darwin' && !flags.has('--dry-run') && !flags.has('--help')) {
    throw new Error('The mac target needs a macOS host');
  }
  return { platforms, editions, arch, requireInstallers, skipBuild: flags.has('--skip-build'), dryRun: flags.has('--dry-run'), help: flags.has('--help') };
}
