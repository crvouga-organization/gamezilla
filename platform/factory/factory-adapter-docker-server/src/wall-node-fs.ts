// @io-wall-ok filesystem
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

export type Files = {
  readonly reset: () => void;
  readonly write: (path: string, content: string) => void;
  readonly read: (path: string) => string;
};

export function diskFiles(
  root: string,
  git: (args: string[]) => string
): Files {
  const home = realpathSync(root);
  const inside = (path: string) => {
    const folder = realpathSync(dirname(join(home, path)));
    if (folder !== home && !folder.startsWith(`${home}/`))
      throw new Error(`${path} leaves the repository`);
    return join(folder, basename(path));
  };
  return {
    reset() {
      git([
        '-c',
        'core.hooksPath=/dev/null',
        'checkout',
        '-q',
        'HEAD',
        '--',
        '.',
      ]);
      git(['clean', '-fdq']);
    },
    write(path, content) {
      mkdirSync(dirname(join(home, path)), { recursive: true });
      writeFileSync(inside(path), content);
    },
    read: (path) => readFileSync(inside(path), 'utf8'),
  };
}
