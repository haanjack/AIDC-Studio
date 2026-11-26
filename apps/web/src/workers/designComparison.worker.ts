import { evaluateDesignComparison, type CatalogLibrary, type DesignComparisonConditions, type DesignComparisonResult, type DesignComparisonSide, type InferenceXBaseline } from '@aidc/core';

export interface DesignComparisonRequest {
  sides: [DesignComparisonSide, DesignComparisonSide];
  conditions: DesignComparisonConditions;
  library: CatalogLibrary;
  benchmark?: InferenceXBaseline;
}

export type DesignComparisonResponse =
  | { completed: 1 }
  | { results: [DesignComparisonResult, DesignComparisonResult] }
  | { error: string };

self.onmessage = ({ data }: MessageEvent<DesignComparisonRequest>) => {
  const send = (value: DesignComparisonResponse) => self.postMessage(value);
  try {
    const a = evaluateDesignComparison(data.sides[0], data.conditions, data.library, data.benchmark);
    send({ completed: 1 });
    const b = evaluateDesignComparison(data.sides[1], data.conditions, data.library, data.benchmark);
    send({ results: [a, b] });
  } catch (error) {
    send({ error: error instanceof Error ? error.message : String(error) });
  }
};
