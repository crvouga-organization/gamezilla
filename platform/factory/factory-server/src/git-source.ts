import type { Spawn } from '@platform/factory-shared/host-ports';
import { Unavailable } from '@platform/factory-shared/unavailable';
import type { Source } from '@platform/factory-shared/work-ports';

export type Git = (args: readonly string[]) => string;

export function gitCommand(spawn: Spawn): Git {
  return (args) => {
    const done = spawn('git', args);
    if (done.status === 0 || (args[0] === 'grep' && done.status === 1))
      return done.stdout;
    throw new Unavailable(`git ${args[0] ?? ''} failed`);
  };
}

export function gitSource(git: Git, roots: readonly string[]): Source {
  return {
    revision: async () => git(['rev-parse', 'HEAD']).trim(),
    files: async () =>
      new Set(git(['ls-tree', '-r', '--name-only', '-z', 'HEAD']).split('\0')),
    read: async (path) => git(['show', `HEAD:${path}`]),
    search: async (text) =>
      git(['grep', '-nIF', '-m8', '-e', text, 'HEAD', '--', ...roots])
        .split('\n')
        .filter(Boolean)
        .map((line) => line.slice('HEAD:'.length)),
  };
}
