// @io-wall-ok filesystem random
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  coverageReport,
  type Manifest,
  type Scenario,
} from '@pkgs/experience-harness-ts/contracts';
import { renameReplacing } from '@pkgs/fs-server-ts/rename-replacing';
import { storage } from './environment';
import { readLibrary } from './library';
export function saveResult(dir: string, result: Manifest) {
  const path = join(dir, 'manifest.json');
  writeFileSync(path + '.tmp', JSON.stringify(result, null, 2));
  renameReplacing(path + '.tmp', path);
}
export function report(specs: Scenario[]) {
  const lib = readLibrary(specs);
  mkdirSync(storage, { recursive: true });
  const path = join(storage, 'coverage.json');
  const temp = path + '.' + executionId();
  writeFileSync(
    temp,
    JSON.stringify(
      coverageReport.parse({
        schema: 1,
        registry: specs,
        version: lib.version,
        coverage: lib.coverage,
        problems: lib.problems,
      }),
      null,
      2
    )
  );
  renameReplacing(temp, path);
  return lib;
}

export const executionId = () => randomUUID();
