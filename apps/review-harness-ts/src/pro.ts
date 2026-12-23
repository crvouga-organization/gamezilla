// @io-wall-ok filesystem environment
import { existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs';

import { join, resolve } from 'node:path';

const moduleDir = resolve(import.meta.dirname, '../node_modules/@heroui-pro');
const pro = join(moduleDir, 'react');
const source = resolve(
  process.env['HEROUI_PRO_DIR'] ??
    join(
      process.env['HOME'] ?? process.env['USERPROFILE'] ?? '.',
      '.heroui/cache/react/1.0.1'
    )
);
const target = existsSync(pro) ? pro : source;
if (!existsSync(join(target, 'package.json')))
  throw Error(
    'HeroUI Pro React 1.0.1 is required. Set HEROUI_PRO_DIR to the licensed package directory.'
  );
const meta: unknown = JSON.parse(
  readFileSync(join(target, 'package.json'), 'utf8')
);
if (
  typeof meta !== 'object' ||
  meta === null ||
  !('name' in meta) ||
  !('version' in meta) ||
  meta.name !== '@heroui-pro/react' ||
  meta.version !== '1.0.1'
)
  throw Error('Expected @heroui-pro/react 1.0.1 in ' + target);
if (target === source) {
  mkdirSync(moduleDir, { recursive: true });
  symlinkSync(source, pro, 'dir');
}
