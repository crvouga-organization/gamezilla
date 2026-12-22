import type { ObjectStore } from '@pkgs/object-store-root-shared-ts/interface';
import { createNodeFsObjectStore } from './impl-node-fs';
import { wallNodeFs } from './wall-node-fs';

const REPO_TREE_SKIP_DIRS: ReadonlySet<string> = new Set([
  'node_modules',
  'dist',
  '.git',
  '.turbo',
  'coverage',
  '.wrangler',
  'ios',
  'android',
  'data',
]);

export type CreateRepoTreeObjectStoreArgs = {
  readonly rootDir: string;
  readonly skipDirNames?: ReadonlySet<string>;
};

export function createRepoTreeObjectStore(
  args: CreateRepoTreeObjectStoreArgs
): ObjectStore {
  return createNodeFsObjectStore({
    rootDir: args.rootDir,
    fs: wallNodeFs(),
    layout: 'tree',
    skipDirNames: args.skipDirNames ?? REPO_TREE_SKIP_DIRS,
  });
}
