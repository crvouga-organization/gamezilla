// @io-wall-ok filesystem
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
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

const ROOT = join(import.meta.dirname, '../../../..');

export const TYPE_BATCH_TASK = '@platform/workspace-cli-harness#verify:type-batch';
export const TYPE_BATCH_ENV = 'VERIFY_TYPE_BATCH';

const TYPE_CHECK = '#tc';
const COMMAND =
  'tsc --noEmit --incremental --tsBuildInfoFile .cache/tc.tsbuildinfo -p ./tsconfig.tc.json';
const PACKAGE = /^(?:apps|libs|pkgs)\/[a-z0-9-]+$/;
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

export function sharesTypeOptions(root = ROOT): (directory: string) => boolean {
  const shared = jsonRecordField(
    readRecord(join(root, 'tsconfig.base.json')),
    'compilerOptions'
  );
  return (directory) => {
    const manifest = join(root, directory, 'package.json');
    if (!PACKAGE.test(directory) || !existsSync(manifest)) return false;
    if (jsonRecordField(readRecord(manifest), 'scripts')?.['tc'] !== COMMAND)
      return false;
    const config = readRecord(join(root, directory, 'tsconfig.tc.json'));
    if (config['extends'] !== '../../tsconfig.base.json') return false;
    if (Object.keys(config).some((key) => !CONFIG_KEYS.has(key))) return false;
    const options = jsonRecordField(config, 'compilerOptions') ?? {};
    return Object.entries(options).every(([name, value]) =>
      isDeepStrictEqual(value, shared?.[name])
    );
  };
}

export function editedPackages(changes: readonly Change[]): string[] {
  const directories = changes.map(({ path }) =>
    path.split('/').slice(0, 2).join('/')
  );
  return [...new Set(directories)].filter((name) => PACKAGE.test(name)).sort();
}

export function sharedTypeChecks<T extends HashedTask>(
  tasks: readonly T[],
  changes: readonly Change[] | undefined,
  root = ROOT
): readonly T[] {
  if (changes === undefined) return [];
  const edited = new Set(editedPackages(changes));
  const standard = sharesTypeOptions(root);
  const shared = tasks.filter((task) => {
    if (!task.taskId.endsWith(TYPE_CHECK)) return false;
    const directory = task.taskId.slice(1, -TYPE_CHECK.length);
    return !edited.has(directory) && standard(directory);
  });
  return shared.length > 1 ? shared : [];
}

export function configureTypeBatch(
  tasks: readonly HashedTask[],
  changes: readonly Change[] | undefined,
  env: NodeJS.ProcessEnv
): string[] {
  if (tasks.length === 0) return [];
  env[TYPE_BATCH_ENV] = JSON.stringify({
    packages: tasks.map((task) => task.taskId.slice(1, -TYPE_CHECK.length)),
    hashes: tasks.map((task) => task.hash),
    edited: editedPackages(changes ?? []),
  });
  return [TYPE_BATCH_TASK];
}

export function readTypeBatch(env: NodeJS.ProcessEnv): TypeBatch {
  const value: unknown = JSON.parse(env[TYPE_BATCH_ENV] ?? 'null');
  const packages = jsonStringArray(jsonField(value, 'packages'));
  const edited = jsonStringArray(jsonField(value, 'edited'));
  if (
    packages === undefined ||
    edited === undefined ||
    packages.length === 0 ||
    packages.length !== jsonArrayField(value, 'hashes')?.length ||
    ![...packages, ...edited].every((name) => PACKAGE.test(name))
  )
    throw new Error('Invalid type batch assignment');
  return { packages, edited };
}
