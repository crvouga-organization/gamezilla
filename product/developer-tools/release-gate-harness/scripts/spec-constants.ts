import { resolve } from 'node:path';

export const REPO_ROOT = resolve(import.meta.dir, '../../../..');
export const MODELS_RUNNER =
  'bun run ../../product/developer-tools/release-gate-harness/scripts/verify-models.ts';
export {
  MAX_CONTRACT_PARTS,
  MAX_SPEC_PARTS,
} from '@platform/workspace-cli-harness/test-parts';
export const MAX_MODEL_PARTS = 22;
