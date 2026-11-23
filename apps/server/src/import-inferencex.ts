import { DEFAULTS } from './paths.ts';
import { importInferenceXBaseline } from './inferencexImport.ts';

if (process.argv.includes('--help')) {
  console.log('Usage: npm run benchmarks:inferencex -- [/path/to/projects]');
} else {
  const result = await importInferenceXBaseline(process.argv[2] ?? DEFAULTS.dataDir);
  for (const model of result.models) {
    if (model.error) {
      console.error(`${model.model}: ${model.error}${model.keptPrevious ? ' (kept prior import)' : ''}`);
      process.exitCode = 1;
    } else {
      console.log(`${model.model}: ${model.rows} single-turn, ${model.agenticRows} AgentX rows`);
    }
  }
  if (result.regression) console.log(`Regression: ${result.regression.conditions} conditions, ${result.regression.runs} runs`);
  if (result.imported) console.log(result.file);
}
