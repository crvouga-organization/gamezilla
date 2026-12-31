import { createLeanProofs } from '@platform/formal-tools-server/lean';
import { FORMAL_DIR, LEAN_DIR, LEAN_SOURCE_DIR } from './paths';

export const { buildLean, leanAxioms, leanVectors } = createLeanProofs(
  FORMAL_DIR,
  LEAN_DIR,
  LEAN_SOURCE_DIR
);
