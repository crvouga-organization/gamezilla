import { Unavailable } from '../../domain/unavailable';
import type { Spawn } from '../../ports/host';
import type { Source } from '../../ports/work';

export type Git = (args: readonly string[]) => string;

export function gitCommand(spawn: Spawn): Git {
  return (args) => {
    const done = spawn('git', args);
    if (done.status === 0 || (args[0] === 'grep' && done.status === 1))
      return done.stdout;
    throw new Unavailable(`git ${args[0] ?? ''} failed`);
  };
}

const ROOTS = ['apps', 'product', 'platform', 'docs'];

export function gitSource(git: Git): Source {
  return {
    revision: async () => git(['rev-parse', 'HEAD']).trim(),
    files: async () =>
      new Set(git(['ls-tree', '-r', '--name-only', '-z', 'HEAD']).split('\0')),
    read: async (path) => git(['show', `HEAD:${path}`]),
    search: async (text) =>
      git(['grep', '-nIF', '-m8', '-e', text, 'HEAD', '--', ...ROOTS])
        .split('\n')
        .filter(Boolean)
        .map((line) => line.slice('HEAD:'.length)),
  };
}
