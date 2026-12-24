#!/usr/bin/env bun
// @io-wall-ok filesystem locale process

import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  contextSpecPaths,
  specFolders,
} from '@platform/conformance-server/spec-locations';
import { storedSpecKey } from '@platform/conformance-server/stored-contexts';
import { renderAlertDocuments } from '@platform/openslo-shared/alert-yaml';
import { parseObjectiveFiles } from '../src/objective-files';
import { sloAlertBundle } from '../src/slo-alerts';

const REPO_ROOT = resolve(import.meta.dir, '../../../..');
export const POLICIES_FILE =
  'product/infrastructure/infra-observability-server/slo-alert-policies.openslo.yaml';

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
