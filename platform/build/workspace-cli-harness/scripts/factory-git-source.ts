import type { Command } from './factory-command';
import type { Source } from './factory-core';

const ROOTS = ['apps', 'product', 'platform', 'docs'];

export function gitSource(command: Command) {
  const source: Source = {
    files: () =>
      new Set(
        command('git', ['ls-tree', '-r', '--name-only', '-z', 'HEAD']).split(
          '\0'
        )
      ),
    read: (path) => command('git', ['show', `HEAD:${path}`]),
    search: (text) =>
      command('git', [
        'grep',
        '-nIF',
        '-m8',
        '-e',
        text,
        'HEAD',
        '--',
        ...ROOTS,
      ])
        .split('\n')
        .filter(Boolean)
        .map((line) => line.slice('HEAD:'.length)),
  };
  return {
    source,
    revision: () => command('git', ['rev-parse', 'HEAD']).trim(),
  };
}
