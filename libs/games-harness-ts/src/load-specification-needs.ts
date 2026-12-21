// @io-wall-ok filesystem
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
} from 'node:fs';
import { join } from 'node:path';
import type { ConformanceNeed } from './game-conformance';

type NeedCheck = (value: string) => value is ConformanceNeed;

function needsOf(
  file: string,
  value: unknown,
  isNeed: NeedCheck
): readonly ConformanceNeed[] {
  if (
    !Array.isArray(value) ||
    !value.length ||
    !value.every(
      (item): item is ConformanceNeed =>
        typeof item === 'string' && isNeed(item)
    )
  )
    throw new Error(file + ' does not list conformance needs');
  if (new Set(value).size !== value.length)
    throw new Error(file + ' lists duplicate conformance needs');
  return value;
}

function readNeeds(directory: string, file: string, isNeed: NeedCheck) {
  if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*\.json$/.test(file))
    throw new Error('Unexpected specification name: ' + file);
  const path = join(directory, file);
  const entry = lstatSync(path);
  if (!entry.isFile() || entry.nlink !== 1)
    throw new Error('Expected an owned specification file: ' + file);
  const handle = openSync(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
  );
  try {
    const stat = fstatSync(handle);
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      stat.dev !== entry.dev ||
      stat.ino !== entry.ino
    )
      throw new Error('Expected an owned specification file: ' + file);
    const value: unknown = JSON.parse(readFileSync(handle, 'utf8'));
    return needsOf(file, value, isNeed);
  } finally {
    closeSync(handle);
  }
}

export function specificationNeedsIn(
  directory: string,
  isNeed: NeedCheck
): Readonly<Record<string, readonly ConformanceNeed[]>> {
  if (realpathSync(directory) !== directory)
    throw new Error('Expected an owned specification directory');
  const files = readdirSync(directory).sort();
  if (!files.length) throw new Error('No game specifications found');
  return Object.fromEntries(
    files.map((file) => [file.slice(0, -5), readNeeds(directory, file, isNeed)])
  );
}

export function loadSpecificationNeeds(
  isNeed: NeedCheck
): Promise<Readonly<Record<string, readonly ConformanceNeed[]>>> {
  return new Promise<Readonly<Record<string, readonly ConformanceNeed[]>>>(
    (resolve) => {
      resolve(
        specificationNeedsIn(join(import.meta.dir, '../specifications'), isNeed)
      );
    }
  );
}
