// @io-wall-ok filesystem

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { slashPath } from '@platform/os-shared/slash-path';
import { modelShapeIssues } from '@platform/quint-shared/shape';
import { formatModelShapeIssue } from '@platform/quint-shared/shape-model';
import { REPO_ROOT, SPECS_DIR } from './spec-constants';
import { maintenanceVocabulary } from './spec-glossary';

export function modelShapeProblems(
  campaignDomains: ReadonlySet<string>,
  root = REPO_ROOT,
  maintenanceContexts: ReadonlySet<string> = new Set(
    maintenanceVocabulary().keys()
  )
): readonly string[] {
  const files = [
    ...new Bun.Glob('**/*.qnt').scanSync({ cwd: join(root, SPECS_DIR) }),
  ]
    .map(slashPath)
    .sort();
  const problems: string[] = [];
  for (const file of files) {
    if (file === 'events.qnt' || file.endsWith('/events.qnt')) continue;
    if (campaignDomains.has(file.split('/')[0] ?? '')) continue;
    const specUri = `${SPECS_DIR}/${file}`;
    const text = readFileSync(join(root, specUri), 'utf8');
    const maintenance = /^\/\/ @model-profile: maintenance\s*$/m.test(text);
    if (
      maintenance !==
      maintenanceContexts.has(present(file.split('/')[0], "file.split('/')[0]"))
    ) {
      problems.push(
        `${specUri}: model profile must match its bounded context's glossary profile`
      );
    }
    for (const found of modelShapeIssues(text, specUri)) {
      problems.push(formatModelShapeIssue(specUri, found));
    }
  }
  return problems;
}
