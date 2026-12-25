// @io-wall-ok filesystem

import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  isJsonRecord,
  type JsonRecord,
  jsonArrayField,
  jsonField,
  jsonRecordField,
  jsonStringArray,
} from './json-fields';
import type { Change } from './pr-selection';
import {
  readWorkspaceModel,
  repositoryWorkspace,
  type WorkspaceModel,
} from './workspace-model';

const ROOT = join(import.meta.dirname, '../../../..');

export const TYPE_BATCH_TASK =
  '@platform/workspace-cli-harness#verify:type-batch';
export const TYPE_BATCH_ENV = 'VERIFY_TYPE_BATCH';

const TYPE_CHECK = '#tc';
const COMMAND =
  'tsc --noEmit --incremental --tsBuildInfoFile .cache/tc.tsbuildinfo -p ./tsconfig.tc.json';
const CONFIG_KEYS: ReadonlySet<string> = new Set([
  'extends',
  'compilerOptions',
  'include',
  'exclude',
]);

type HashedTask = { readonly taskId: string; readonly hash: string };

export type TypeBatch = {
  readonly packages: readonly string[];
  readonly edited: readonly string[];
};

function readRecord(path: string): JsonRecord {
  const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!isJsonRecord(value)) throw new Error(`Expected an object in ${path}`);
  return value;
}

export function sharesTypeOptions(
  root = ROOT,
  model = readWorkspaceModel(root)
): (directory: string) => boolean {
  const shared = jsonRecordField(
    readRecord(join(root, 'tsconfig.base.json')),
    'compilerOptions'
  );
  return (directory) => {
    const manifest = model.byDir.get(directory)?.raw;
    if (!manifest || jsonRecordField(manifest, 'scripts')?.['tc'] !== COMMAND)
      return false;
    const config = readRecord(join(root, directory, 'tsconfig.tc.json'));
    const base = config['extends'];
    if (
      typeof base !== 'string' ||
      resolve(root, directory, base) !== resolve(root, 'tsconfig.base.json')
    )
      return false;
    if (Object.keys(config).some((key) => !CONFIG_KEYS.has(key))) return false;
    const options = jsonRecordField(config, 'compilerOptions') ?? {};
    return Object.entries(options).every(([name, value]) =>
      isDeepStrictEqual(value, shared?.[name])
    );
  };
}

export function editedPackages(
  changes: readonly Change[],
  model = repositoryWorkspace()
): string[] {
  const directories = changes.flatMap(
    ({ path }) => model.owner(path)?.dir ?? []
  );
  return [...new Set(directories)].sort();
}

function taskDirectory(taskId: string, model: WorkspaceModel) {
  const pkg = model.byName.get(taskId.slice(0, -TYPE_CHECK.length));
  if (!pkg) throw new Error('Unknown workspace task ' + taskId);
  return pkg.dir;
}

export function sharedTypeChecks<T extends HashedTask>(
  tasks: readonly T[],
  changes: readonly Change[] | undefined,
  root = ROOT
): readonly T[] {
  if (changes === undefined) return [];
  const model = readWorkspaceModel(root);
  const edited = new Set(editedPackages(changes, model));
  const standard = sharesTypeOptions(root, model);
  const shared = tasks.filter((task) => {
    if (!task.taskId.endsWith(TYPE_CHECK)) return false;
    const directory = model.byName.get(
      task.taskId.slice(0, -TYPE_CHECK.length)
    )?.dir;
    return (
      directory !== undefined && !edited.has(directory) && standard(directory)
    );
  });
  return shared.length > 1 ? shared : [];
}

export function configureTypeBatch(
  tasks: readonly HashedTask[],
  changes: readonly Change[] | undefined,
  env: NodeJS.ProcessEnv,
  model = repositoryWorkspace()
): string[] {
  if (tasks.length === 0) return [];
  env[TYPE_BATCH_ENV] = JSON.stringify({
    packages: tasks.map((task) => taskDirectory(task.taskId, model)),
    hashes: tasks.map((task) => task.hash),
    edited: editedPackages(changes ?? [], model),
  });
  return [TYPE_BATCH_TASK];
}

export function readTypeBatch(
  env: NodeJS.ProcessEnv,
  model = repositoryWorkspace()
): TypeBatch {
  const value: unknown = JSON.parse(env[TYPE_BATCH_ENV] ?? 'null');
  const packages = jsonStringArray(jsonField(value, 'packages'));
  const edited = jsonStringArray(jsonField(value, 'edited'));
  if (
    packages === undefined ||
    edited === undefined ||
    packages.length === 0 ||
    packages.length !== jsonArrayField(value, 'hashes')?.length ||
    ![...packages, ...edited].every((name) => model.byDir.has(name))
  )
    throw new Error('Invalid type batch assignment');
  return { packages, edited };
}
