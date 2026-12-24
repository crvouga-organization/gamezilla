import { resolve } from 'node:path';

export const REPO_ROOT = resolve(import.meta.dir, '../../..');
export const SPECS_DIR = 'specs';
export const MODELS_RUNNER =
  'bun run ../../libs/release-gate-harness-ts/scripts/verify-models.ts';
export {
  MAX_CONTRACT_PARTS,
  MAX_SPEC_PARTS,
} from '@libs/tools-harness-ts/test-parts';
export const MAX_MODEL_PARTS = 22;
