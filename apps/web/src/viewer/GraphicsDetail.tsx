import { createContext, useContext } from 'react';
import { useGraphics } from '../app/graphics.ts';

/** A native snapshot may prepare detail without changing the user's persisted browser preset. */
export const GraphicsDetailOverride = createContext<boolean | null>(null);
export function useDetailedGraphics() {
  const override = useContext(GraphicsDetailOverride);
  const detailed = useGraphics(s => s.options.detailed);
  return override ?? detailed;
}
