import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import {
  clearGitRepositoryPaths,
  temporaryGitDirectory,
} from '../src/isolated-git';

test('a disposable repository cannot inherit the calling worktree or index', () => {
  const env: NodeJS.ProcessEnv = {
    GIT_DIR: '/source/.git',
    GIT_WORK_TREE: '/source',
    GIT_COMMON_DIR: '/source/.git',
    GIT_INDEX_FILE: '/source/custom-index',
    GIT_OBJECT_DIRECTORY: '/source/objects',
    GIT_ALTERNATE_OBJECT_DIRECTORIES: '/source/objects',
    GIT_CONFIG_NOSYSTEM: '1',
    PATH: '/bin',
  };
  clearGitRepositoryPaths(env);
  expect(env).toEqual({ GIT_CONFIG_NOSYSTEM: '1', PATH: '/bin' });
});

test('a failing fixture restores inherited paths and drops its own overrides', () => {
  const inherited = {
    GIT_DIR: '/parent/.git',
    GIT_INDEX_FILE: '/parent/index',
    PATH: '/bin',
  };
  const env: NodeJS.ProcessEnv = { ...inherited };
  let directory = '';
  expect(() => {
    using fixture = temporaryGitDirectory(env);
    directory = fixture.root;
    expect(existsSync(directory)).toBe(true);
    expect(env).toEqual({ PATH: '/bin' });
    env['GIT_WORK_TREE'] = directory;
    throw new Error('fixture failed');
  }).toThrow('fixture failed');
  expect(env).toEqual(inherited);
  expect(existsSync(directory)).toBe(false);
});
