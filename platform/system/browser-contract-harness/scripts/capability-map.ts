// @io-wall-ok filesystem process

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceOwner,
} from '@platform/fs-server/workspaces';
import {
  BROWSER_CAPABILITIES,
  capabilityDocument,
} from '../src/capability-map';

const ROOT = findWorkspaceRoot(import.meta.dir);
const WORKSPACES = readWorkspaces(ROOT);
const ownerOf = workspaceOwner(WORKSPACES, ROOT);
const { values } = parseArgs({
  options: { users: { type: 'boolean', default: false } },
});

function usersOf(adapter: string): readonly string[] {
  const workspace = ownerOf(adapter);
  if (workspace === undefined) throw new Error(`No workspace owns ${adapter}`);
  const module =
    workspace.name +
    '/' +
    adapter.slice((workspace.path + '/src/').length, -'.ts'.length);
  const found = Bun.spawnSync(
    [
      'git',
      'grep',
      '-l',
      '-F',
      `'${module}'`,
      '--',
      ...WORKSPACES.map(({ path }) => path),
    ],
    { cwd: ROOT }
  );
  return found.stdout
    .toString()
    .split('\n')
    .filter((path) => path.includes('/src/'));
}

if (values.users)
  for (const { name, adapters } of BROWSER_CAPABILITIES)
    process.stdout.write(
      `${name}\n${adapters
        .flatMap(usersOf)
        .map((path) => `  ${path}\n`)
        .join('')}`
    );
else writeFileSync(join(ROOT, 'docs/BROWSER.md'), capabilityDocument());
