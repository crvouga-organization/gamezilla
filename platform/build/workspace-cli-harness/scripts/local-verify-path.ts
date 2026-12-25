// @io-wall-ok filesystem process
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { jsonField } from './json-fields';
import { REPO_ROOT } from './lint-package-inputs';
import { workspace } from './workspace-tools';

export function verificationNamespace(root: string): string {
  const { files, path } = workspace.verificationNamespace;
  for (const file of files) {
    const source = join(root, file);
    if (!existsSync(source)) continue;
    let value: unknown = JSON.parse(readFileSync(source, 'utf8'));
    for (const key of path) value = jsonField(value, key);
    if (typeof value === 'string' && value.length > 0) return value;
    throw new Error(`Invalid verification namespace in ${file}`);
  }
  throw new Error('Missing verification namespace');
}

export function localVerifyLeasePath(home: string = homedir()): string {
  return join(
    home,
    '.cache',
    verificationNamespace(REPO_ROOT),
    'local-verify.sqlite'
  );
}
