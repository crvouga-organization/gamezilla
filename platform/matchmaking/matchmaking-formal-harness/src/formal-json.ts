// @io-wall-ok filesystem
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FORMAL_DIR } from './paths';

export function readFormalManifest(kind: 'lean' | 'tla'): unknown {
  return JSON.parse(
    readFileSync(join(FORMAL_DIR, kind, 'manifest.json'), 'utf8')
  );
}
