import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { recall } from '@product/test-world-harness/spec-world';

export function recalledText(w: HarnessWorld, key: string): string {
  const value = recall(w, key);
  if (typeof value !== 'string')
    throw new Error(`"${key}" was remembered as ${typeof value}, not text`);
  return value;
}
