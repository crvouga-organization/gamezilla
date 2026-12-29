// @io-wall-ok filesystem
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { Change } from './factory-core';
import type { Box } from './factory-sandbox';

const CHECK_SECONDS = 900;
const RUN_SECONDS = 300;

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

export function workspace(files: Files, box: Box) {
  const apply = (changes: readonly Change[]) => {
    files.reset();
    for (const { path, content } of changes) files.write(path, content);
  };
  return {
    tidy(changes: readonly Change[]): Change[] {
      apply(changes);
      const paths = changes
        .map(({ path }) => path)
        .filter((path) => /\.(tsx?|css)$/.test(path));
      if (paths.length)
        box(
          `node_modules/.bin/biome check --write ${paths.map((path) => `'${path}'`).join(' ')}`,
          RUN_SECONDS
        );
      return changes.map(({ path }) => ({ path, content: files.read(path) }));
    },
    run(changes: readonly Change[], command: string): string {
      apply(changes);
      return box(command, RUN_SECONDS).text;
    },
    check(changes: readonly Change[]): string | undefined {
      apply(changes);
      const tests = changes
        .map(({ path }) => path)
        .filter((path) => /\.test\.tsx?$/.test(path));
      const steps = [
        'bun agent check',
        ...tests.map((path) => `bun agent check --tests --path '${path}'`),
      ];
      for (const step of steps) {
        const result = box(step, CHECK_SECONDS);
        if (!result.ok) return `${step} failed:\n${result.text}`;
      }
      return undefined;
    },
  };
}
