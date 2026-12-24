// @io-wall-ok filesystem

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  contextSpecPaths,
  specFolders,
} from '@platform/conformance-server/spec-locations';
import { modelShapeIssues } from '@platform/quint-shared/shape';
import { formatModelShapeIssue } from '@platform/quint-shared/shape-model';
import { REPO_ROOT } from './spec-constants';
import { maintenanceVocabulary } from './spec-glossary';

export function modelShapeProblems(
  campaignDomains: ReadonlySet<string>,
  root = REPO_ROOT,
  maintenanceContexts: ReadonlySet<string> = new Set(
    maintenanceVocabulary().keys()
  )
): readonly string[] {
  const files = specFolders(root)
    .filter(({ context }) => !campaignDomains.has(context))
    .flatMap(({ context }) =>
      contextSpecPaths(root, context, '.qnt').map((specUri) => ({
        context,
        specUri,
      }))
    );
  const problems: string[] = [];
  for (const { context, specUri } of files) {
    if (specUri.endsWith('/events.qnt')) continue;
    const text = readFileSync(join(root, specUri), 'utf8');
    const maintenance = /^\/\/ @model-profile: maintenance\s*$/m.test(text);
    if (maintenance !== maintenanceContexts.has(context)) {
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
