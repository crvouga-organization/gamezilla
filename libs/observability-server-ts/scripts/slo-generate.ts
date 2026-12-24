#!/usr/bin/env bun
// @io-wall-ok filesystem locale process

import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  contextSpecPaths,
  specFolders,
} from '@pkgs/conformance-server-ts/spec-locations';
import { storedSpecKey } from '@pkgs/conformance-server-ts/stored-contexts';
import { renderAlertDocuments } from '@pkgs/openslo-shared-ts/alert-yaml';
import { parseObjectiveFiles } from '../src/objective-files';
import { sloAlertBundle } from '../src/slo-alerts';

const REPO_ROOT = resolve(import.meta.dir, '../../..');
export const POLICIES_FILE =
  'libs/observability-server-ts/slo-alert-policies.openslo.yaml';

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

if (import.meta.main) {
  const docs = parseObjectiveFiles(objectiveTexts()).map((file) => file.doc);
  writeFileSync(
    join(REPO_ROOT, POLICIES_FILE),
    renderAlertDocuments(sloAlertBundle(docs))
  );
  process.stdout.write(`wrote ${POLICIES_FILE}\n`);
}
