// The server's analysis, off its event loop: started by analysis-jobs.ts, which sends the jobs.
//
// Every analysis the server made — POST /api/analyze, the check of an imported file, the diff and the restore of versions, the
// operations runs, and the five-number summary of every version snapshot, so of every save — ran on the main thread, and held
// the event loop for as long as it took. Measured on the reference hall of 64 pods (2,050 items): 784 ms for /api/analyze,
// 573 for an import, and 170 ms for every save — with every other request, the autosaves and the lock heartbeats of everyone
// else, waiting on it. Here the same functions run on a thread of their own.
import { parentPort } from 'node:worker_threads';
import { analyzeProject, analyzeProjectSummary, resolveCatalog, withCatalog } from '@aidc/core';
import type { AnalysisJob } from './analysis-jobs.ts';

const port = parentPort;
if (!port) throw new Error('analysis-worker.ts runs only as a worker thread');

port.on('message', (job: AnalysisJob & { id: number }) => {
  const reply = (message: Record<string, unknown>) => port.postMessage({ id: job.id, ...message });
  try {
    // the effective catalog of the project with the server's library, as every request has it (app.ts)
    const catalog = resolveCatalog(job.project, job.library);
    if (job.kind === 'summary') reply({ ok: true, summary: withCatalog(catalog, () => analyzeProjectSummary(job.project)) });
    else {
      const analysis = withCatalog(catalog, () => analyzeProject(job.project, job.baseline, job.options));
      if (job.text) reply({ ok: true, json: JSON.stringify(analysis) });
      else reply({ ok: true, analysis });
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    reply({ ok: false, status: /not implemented/i.test(message) ? 501 : 500, message });
  }
});
