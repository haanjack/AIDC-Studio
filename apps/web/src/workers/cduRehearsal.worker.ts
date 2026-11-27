import { rehearseCduOutage, type CatalogLibrary, type CduRehearsalInput, type CduRehearsalResult, type Project } from '@aidc/core';

export interface CduRehearsalJob {
  project: Project;
  library: CatalogLibrary;
  input: CduRehearsalInput;
}

export type CduRehearsalReply = { result: CduRehearsalResult } | { error: string };

self.onmessage = ({ data }: MessageEvent<CduRehearsalJob>) => {
  try {
    self.postMessage({ result: rehearseCduOutage(data.project, data.input, data.library) } satisfies CduRehearsalReply);
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'maintenance-solver' } satisfies CduRehearsalReply);
  }
};
