import { posix, resolve } from 'node:path';

export const REPO_ROOT = resolve(import.meta.dir, '../../../..');

const MODELS_RUNNER =
  'product/developer-tools/release-gate-harness/scripts/verify-models.ts';
const SPEC_RUNNER =
  'product/developer-tools/test-world-harness/scripts/test-spec.ts';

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
} from '@platform/workspace-cli-harness/test-parts';
export const MAX_MODEL_PARTS = 22;
