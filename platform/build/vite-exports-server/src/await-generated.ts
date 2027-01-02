// @io-wall-ok filesystem environment process
import { existsSync, readFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import type { Plugin } from 'vite';

const LOOK_EVERY_MS = 20;
const LONGEST_WAIT_MS = 120_000;

async function finished(outcomeFile: string, limitMs: number): Promise<void> {
  for (let waited = 0; waited < limitMs; waited += LOOK_EVERY_MS) {
    if (existsSync(outcomeFile)) {
      const outcome = readFileSync(outcomeFile, 'utf8').trim();
      if (outcome === 'ok') return;
      throw new Error(`Generating a file this build reads ${outcome}`);
    }
    await pause(LOOK_EVERY_MS);
  }
  throw new Error(`Nothing wrote ${outcomeFile} in time`);
}

/**
 * Holds only the imports that match `imports` until their generator, which runs
 * beside this build, writes `ok` to `outcomeFile`. Without an outcome file the
 * generated files must already be there, as in every build outside a release.
 */
export function awaitGenerated(
  imports: RegExp,
  outcomeFile: string | undefined,
  limitMs: number = LONGEST_WAIT_MS
): Plugin | undefined {
  if (!outcomeFile) return undefined;
  return {
    name: 'await-generated',
    apply: 'build',
    enforce: 'pre',
    resolveId: {
      order: 'pre',
      filter: { id: imports },
      async handler() {
        await finished(outcomeFile, limitMs);
        return null;
      },
    },
  };
}
