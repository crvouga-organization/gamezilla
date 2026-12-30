// @io-wall-ok filesystem process
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from './remove-tree.ts';

const REPOSITORY_PATHS = [
  'GIT_DIR',
  'GIT_COMMON_DIR',
  'GIT_WORK_TREE',
  'GIT_IMPLICIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_OBJECT_DIRECTORY',
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_GRAFT_FILE',
  'GIT_SHALLOW_FILE',
  'GIT_NAMESPACE',
  'GIT_PREFIX',
] as const;

export function clearGitRepositoryPaths(env: NodeJS.ProcessEnv): void {
  for (const key of REPOSITORY_PATHS) {
    if (!Reflect.deleteProperty(env, key))
      throw new Error(`Cannot clear ${key} for an isolated Git repository`);
  }
}

export function isolateGitRepository(env: NodeJS.ProcessEnv): () => void {
  const inherited = new Map<string, string>();
  for (const key of REPOSITORY_PATHS) {
    const value = env[key];
    if (value !== undefined) inherited.set(key, value);
  }
  clearGitRepositoryPaths(env);
  return () => {
    clearGitRepositoryPaths(env);
    for (const [key, value] of inherited) env[key] = value;
  };
}

export function temporaryGitDirectory(env: NodeJS.ProcessEnv) {
  const restore = isolateGitRepository(env);
  let root: string;
  try {
    root = mkdtempSync(join(tmpdir(), 'git-fixture-'));
  } catch (error) {
    restore();
    throw error;
  }
  return {
    root,
    [Symbol.dispose]() {
      try {
        restore();
      } finally {
        removeTree(root);
      }
    },
  };
}
