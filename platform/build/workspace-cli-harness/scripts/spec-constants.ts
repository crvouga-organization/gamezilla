import { resolve } from 'node:path';

export const REPO_ROOT = resolve(import.meta.dir, '../../../..');
export const SPECS_DIR = 'specs';
export const MODELS_RUNNER =
  'bun run ../../platform/build/workspace-cli-harness/scripts/verify-models.ts';
export const MAX_SPEC_PARTS = 173;
export const MAX_CONTRACT_PARTS = 5;
export const MAX_MODEL_PARTS = 22;
