// @io-wall-ok filesystem environment
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const VERSION = '1.0.1';

export function heroUiProDirectory(): string {
  const home = process.env['HOME'] ?? process.env['USERPROFILE'] ?? '.';
  const directory = resolve(
    process.env['HEROUI_PRO_DIR'] ?? join(home, '.heroui/cache/react', VERSION)
  );
  const manifest = join(directory, 'package.json');
  if (!existsSync(manifest))
    throw new Error(
      `HeroUI Pro React ${VERSION} is required. Set HEROUI_PRO_DIR to the licensed package directory.`
    );
  const meta: unknown = JSON.parse(readFileSync(manifest, 'utf8'));
  const named =
    typeof meta === 'object' &&
    meta !== null &&
    'name' in meta &&
    meta.name === '@heroui-pro/react';
  if (!named) throw new Error(`Expected @heroui-pro/react in ${directory}.`);
  return directory;
}
