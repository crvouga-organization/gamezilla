import { expect, test } from 'bun:test';
import { compileTokenTables } from '../src/document-build';
import * as layers from '../src/layers';
import * as motion from '../src/motion';
import * as colors from '../src/palette-values';
import * as scales from '../src/scale';
import * as sizes from '../src/sizes';
import * as tones from '../src/tones';

const root = '/project/pkgs/ui-root-shared-ts/src/';
const modules = {
  'palette-values': colors,
  scale: scales,
  layers,
  motion,
  sizes,
  tones,
};

test.each(Object.entries(modules))(
  'compiled %s preserves every value and export',
  (name, original) => {
    const code = compileTokenTables(root + name + '.ts');
    if (code === null) throw new Error('Module was not compiled');
    const serialized = Object.fromEntries(
      code.split('\n').map((line) => {
        const match = /^export const (\w+)=(.+);$/.exec(line);
        if (!match?.[1] || !match[2])
          throw new Error('Expected a constant export');
        const value: unknown = JSON.parse(match[2]);
        return [match[1], value];
      })
    );
    expect(serialized).toStrictEqual({ ...original });
  }
);

test.each([
  'other/src/layers.ts',
  root + 'layers.ts?raw',
  root + 'design-tokens.ts',
  root + 'color-palette.ts',
  root + '../src/tones.ts',
])('compilation leaves other modules and queries untouched in %s', (path) => {
  expect(compileTokenTables(path)).toBeNull();
});
