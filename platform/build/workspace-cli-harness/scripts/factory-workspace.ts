// @io-wall-ok filesystem
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Change } from './factory-core';
import type { Box } from './factory-sandbox';

const CHECK_SECONDS = 900;
const RUN_SECONDS = 300;

export type Files = {
  readonly reset: () => void;
  readonly write: (path: string, content: string) => void;
};

export function diskFiles(
  root: string,
  git: (args: string[]) => string
): Files {
  const home = realpathSync(root);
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
      const target = join(home, path);
      mkdirSync(dirname(target), { recursive: true });
      const folder = realpathSync(dirname(target));
      if (folder !== home && !folder.startsWith(`${home}/`))
        throw new Error(`${path} leaves the repository`);
      writeFileSync(target, content);
    },
  };
}

export function workspace(files: Files, box: Box) {
  const apply = (changes: readonly Change[]) => {
    files.reset();
    for (const { path, content } of changes) files.write(path, content);
  };
  return {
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
