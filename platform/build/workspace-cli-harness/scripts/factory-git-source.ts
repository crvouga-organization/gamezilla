import type { Command } from './factory-command';
import type { Source } from './factory-core';

export function gitSource(command: Command) {
  const source: Source = {
    files: () =>
      new Set(
        command('git', ['ls-tree', '-r', '--name-only', '-z', 'HEAD']).split(
          '\0'
        )
      ),
    read: (path) => command('git', ['show', `HEAD:${path}`]),
  };
  return {
    source,
    revision: () => command('git', ['rev-parse', 'HEAD']).trim(),
  };
}
