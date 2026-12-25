import { posix, resolve } from 'node:path';

export const REPO_ROOT = resolve(import.meta.dir, '../../..');

const MODELS_RUNNER = 'libs/release-gate-harness-ts/scripts/verify-models.ts';
const SPEC_RUNNER = 'libs/harness-ts/scripts/test-spec.ts';

export function modelsRunner(dir: string): string {
  return `bun run ${posix.relative(dir, MODELS_RUNNER)}`;
}

export function specRunner(dir: string): string {
  return `bun run ${posix.relative(dir, SPEC_RUNNER)}`;
}

export function runsScript(
  dir: string,
  script: string | undefined,
  want: string
): boolean {
  const fromRoot = (command: string) =>
    command.replace(
      /^bun run (\S+)/,
      (_, path: string) => `bun run ${posix.join(dir, path)}`
    );
  return script !== undefined && fromRoot(script) === fromRoot(want);
}

export {
  MAX_CONTRACT_PARTS,
  MAX_SPEC_PARTS,
} from '@libs/tools-harness-ts/test-parts';
export const MAX_MODEL_PARTS = 22;
