import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseObjectiveFiles } from '@libs/observability-server-ts/objective-files';
import {
  contextSpecPaths,
  specFolders,
} from '@pkgs/conformance-server-ts/spec-locations';
import { storedSpecKey } from '@pkgs/conformance-server-ts/stored-contexts';

export const REPO_ROOT = resolve(import.meta.dir, '../../..');

export function readRepoFile(path: string): string {
  return readFileSync(join(REPO_ROOT, path), 'utf8');
}

function objectiveTexts(): { path: string; text: string }[] {
  return specFolders(REPO_ROOT)
    .flatMap(({ context }) =>
      contextSpecPaths(REPO_ROOT, context, '.openslo.yaml')
    )
    .map((path) => ({
      path,
      text: readFileSync(join(REPO_ROOT, path), 'utf8'),
    }))
    .sort((a, b) => storedSpecKey(a.path).localeCompare(storedSpecKey(b.path)));
}

export function objectiveFiles() {
  return parseObjectiveFiles(objectiveTexts());
}
