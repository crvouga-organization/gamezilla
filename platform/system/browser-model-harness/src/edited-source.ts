// @io-wall-ok filesystem
import { assert } from '@platform/assert-shared/singleton';
import type { BunPlugin } from 'bun';

export type Edit = {
  readonly file: string;
  readonly find: string;
  readonly replace: string;
};

export function edited({ file, find, replace }: Edit): BunPlugin {
  return {
    name: `edits ${file}`,
    setup(build) {
      build.onLoad({ filter: new RegExp(`${file}$`) }, async ({ path }) => {
        const source = await Bun.file(path).text();
        assert.equals(source.split(find).length, 2, `one place in ${file}`);
        return { loader: 'ts', contents: source.replace(find, () => replace) };
      });
    },
  };
}
