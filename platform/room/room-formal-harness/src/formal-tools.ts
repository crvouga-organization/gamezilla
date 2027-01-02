import { join } from 'node:path';
import { checkLean as checkProofs } from '@platform/formal-tools-server/lean';
import { createTlcPool } from '@platform/formal-tools-server/tlc';

export const PACKAGE_ROOT = join(import.meta.dirname, '..');
export const FORMAL_DIR = join(PACKAGE_ROOT, 'formal');
const FORBIDDEN_LEAN_CONSTRUCTS = [
  'sorry',
  'admit',
  'axiom',
  'native_decide',
  'unsafe',
  'partial',
  'opaque',
  'implemented_by',
  'extern',
] as const;

export function forbiddenLeanConstructs(source: string): readonly string[] {
  const code = source.replace(/\/-[\s\S]*?-\//g, '').replace(/--.*$/gm, '');
  return FORBIDDEN_LEAN_CONSTRUCTS.filter((word) =>
    new RegExp(`(^|[^A-Za-z0-9_'.])${word}([^A-Za-z0-9_']|$)`, 'm').test(code)
  );
}

export function checkLean() {
  return checkProofs(FORMAL_DIR, 'roomproofs');
}
export const runTlcPool = createTlcPool({
  formalDir: FORMAL_DIR,
  tlaDir: join(FORMAL_DIR, 'tla'),
  workDir: join(PACKAGE_ROOT, '.cache', 'tlc'),
  module: (config) => {
    if (config.startsWith('unsaved-')) return 'unsaved.tla';
    if (config.startsWith('direct-play-')) return 'directplay.tla';
    return 'room.tla';
  },
  liveness: 'final',
});
