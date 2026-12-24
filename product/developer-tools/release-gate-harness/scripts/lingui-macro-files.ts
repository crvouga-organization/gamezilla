// @io-wall-ok filesystem
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  hasLinguiMacroImport,
  underCatalogSource,
} from '@platform/workspace-cli-harness/lingui-scope';

function importsMacro(file: string): boolean {
  return (
    lstatSync(file, { throwIfNoEntry: false })?.isFile() === true &&
    hasLinguiMacroImport(readFileSync(file, 'utf8'))
  );
}

export function macroFileViolations(
  paths: readonly string[],
  root: string
): readonly string[] {
  return paths
    .filter((path) => /\.[cm]?ts$/.test(path) && underCatalogSource(path))
    .filter((path) => importsMacro(join(root, path)))
    .map(
      (path) =>
        `${path}: Vite compiles Lingui macros in JSX modules only, so this ` +
        'file throws when its screen opens. Rename it to .tsx.'
    );
}
