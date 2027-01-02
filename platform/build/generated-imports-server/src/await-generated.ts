import { boundedAttemptsAsync } from '@platform/async-shared/bounded-iteration';
import { wallSleep } from '@platform/clock-shared/wall-timers';
import { wallOsFs } from '@platform/fs-server/wall-os-fs';
import type { Plugin } from 'vite';

const LOOK_EVERY_MS = 20;
const LONGEST_WAIT_MS = 120_000;

async function waitForGenerator(
  outcomeFile: string,
  limitMs: number
): Promise<void> {
  const files = wallOsFs();
  const looks = Math.ceil(limitMs / LOOK_EVERY_MS);
  const isWritten = await boundedAttemptsAsync(looks, async () => {
    if (files.pathExists(outcomeFile)) return true;
    await wallSleep(LOOK_EVERY_MS);
    return undefined;
  });
  if (!isWritten) throw new Error(`Nothing wrote ${outcomeFile} in time`);
}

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
        await waitForGenerator(outcomeFile, limitMs);
        const written = await this.fs.readFile(outcomeFile, {
          encoding: 'utf8',
        });
        const outcome = written.trim();
        if (outcome !== 'ok')
          throw new Error(`Generating a file this build reads ${outcome}`);
        return null;
      },
    },
  };
}
