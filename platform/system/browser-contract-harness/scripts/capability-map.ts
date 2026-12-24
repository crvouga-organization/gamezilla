// @io-wall-ok filesystem process
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  BROWSER_CAPABILITIES,
  capabilityDocument,
} from '../src/capability-map';

const ROOT = join(import.meta.dir, '../../../..');
const { values } = parseArgs({
  options: { users: { type: 'boolean', default: false } },
});

function usersOf(adapter: string): readonly string[] {
  const [, name = ''] = /^pkgs\/(.+)\.ts$/.exec(adapter) ?? [];
  const module = `@pkgs/${name.replace('/src/', '/')}`;
  const found = Bun.spawnSync(
    ['git', 'grep', '-l', '-F', `'${module}'`, '--', 'apps', 'libs', 'pkgs'],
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
