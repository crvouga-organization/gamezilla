#!/usr/bin/env bun
// @io-wall-ok filesystem locale process

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { renderAlertDocuments } from '@platform/openslo-shared/alert-yaml';
import { slashPath } from '@platform/os-shared/slash-path';
import { parseObjectiveFiles } from '../src/objective-files';
import { generateAlertRules, renderAlertRules } from '../src/slo-alert-rules';
import { sloAlertBundle } from '../src/slo-alerts';

const REPO_ROOT = resolve(import.meta.dir, '../../..');
export const RULES_FILE =
  'product/infra-shared/tofu/modules/observability-views/alert-rules.generated.json';
export const POLICIES_FILE =
  'product/observability-server/slo-alert-policies.openslo.yaml';

function objectiveTexts(): { path: string; text: string }[] {
  const specs = join(REPO_ROOT, 'specs');
  const out: { path: string; text: string }[] = [];
  for (const context of readdirSync(specs, { withFileTypes: true })) {
    if (!context.isDirectory()) continue;
    for (const file of readdirSync(join(specs, context.name))) {
      if (!file.endsWith('.openslo.yaml')) continue;
      const full = join(specs, context.name, file);
      out.push({
        path: slashPath(relative(REPO_ROOT, full)),
        text: readFileSync(full, 'utf8'),
      });
    }
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

if (import.meta.main) {
  const docs = parseObjectiveFiles(objectiveTexts()).map((file) => file.doc);
  writeFileSync(
    join(REPO_ROOT, RULES_FILE),
    renderAlertRules(generateAlertRules(docs))
  );
  writeFileSync(
    join(REPO_ROOT, POLICIES_FILE),
    renderAlertDocuments(sloAlertBundle(docs))
  );
  process.stdout.write(`wrote ${RULES_FILE} and ${POLICIES_FILE}\n`);
}
