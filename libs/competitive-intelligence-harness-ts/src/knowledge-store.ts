// @io-wall-ok filesystem

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type Manifest,
  manifestSchema,
} from '@libs/competitive-intelligence-shared-ts/exploration-manifest';
import {
  type Competitor,
  competitorSchema,
  decisionsSchema,
  type Knowledge,
  type Ours,
  opportunitiesSchema,
  oursSchema,
  type Procedure,
  procedureSchema,
  type Taxonomy,
  taxonomySchema,
} from '@libs/competitive-intelligence-shared-ts/knowledge-model';
import {
  type Candidates,
  type Changes,
  candidatesSchema,
  changesSchema,
  type Policy,
  policySchema,
  runSchema,
} from '@libs/competitive-intelligence-shared-ts/operations-model';
import type * as z from 'zod';
import { canonicalJson } from './canonical-json';
import { writeJson } from './repository-files';

function parseFile<S extends z.ZodType>(path: string, schema: S): z.infer<S> {
  const parsed = schema.safeParse(JSON.parse(readFileSync(path, 'utf8')));
  if (parsed.success) return parsed.data;
  const issues = parsed.error.issues
    .slice(0, 12)
    .map((issue) => `  ${issue.path.join('.')}: ${issue.message}`);
  throw new Error(`${path} does not match its schema\n${issues.join('\n')}`);
}

function jsonFiles(folder: string): string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => join(folder, name));
}

export function loadKnowledge(root: string): Knowledge {
  return {
    taxonomy: loadTaxonomy(root),
    policy: loadPolicy(root),
    procedure: loadProcedure(root),
    competitors: jsonFiles(join(root, 'competitors'))
      .map((path) => parseFile(path, competitorSchema))
      .sort((a, b) => b.priority.popularity - a.priority.popularity),
    ours: loadOurs(root),
    opportunities: parseFile(
      join(root, 'opportunities.json'),
      opportunitiesSchema
    ),
    decisions: parseFile(join(root, 'decisions.json'), decisionsSchema),
    candidates: loadCandidates(root),
    changes: loadChanges(root),
    runs: jsonFiles(join(root, 'runs')).map((path) =>
      parseFile(path, runSchema)
    ),
  };
}

export function loadTaxonomy(root: string): Taxonomy {
  return parseFile(join(root, 'taxonomy.json'), taxonomySchema);
}

export function loadPolicy(root: string): Policy {
  return parseFile(join(root, 'policy.json'), policySchema);
}

export function loadProcedure(root: string): Procedure {
  return parseFile(join(root, 'procedure.json'), procedureSchema);
}

export function loadChanges(root: string): Changes {
  return parseFile(join(root, 'changes.json'), changesSchema);
}

function loadCandidates(root: string): Candidates {
  return parseFile(join(root, 'candidates.json'), candidatesSchema);
}

export function loadOurs(root: string): Ours {
  return parseFile(join(root, 'ours.json'), oursSchema);
}

export function loadCompetitor(root: string, id: string): Competitor {
  return parseFile(join(root, 'competitors', `${id}.json`), competitorSchema);
}

export function loadManifests(root: string, competitor?: string): Manifest[] {
  return jsonFiles(join(root, 'manifests'))
    .filter(
      (path) => competitor === undefined || path.endsWith(`/${competitor}.json`)
    )
    .map((path) => parseFile(path, manifestSchema));
}

function knowledgeFiles(root: string, competitor?: string): string[] {
  const files = [
    ...jsonFiles(root),
    ...['competitors', 'manifests', 'runs'].flatMap((folder) =>
      jsonFiles(join(root, folder))
    ),
  ];
  return competitor === undefined
    ? files
    : files.filter((path) => path.endsWith(`/${competitor}.json`));
}

export function formatKnowledge(root: string, competitor?: string): string[] {
  const files = knowledgeFiles(root, competitor);
  return files.filter((path) =>
    writeJson(path, JSON.parse(readFileSync(path, 'utf8')))
  );
}

export function uncanonicalFiles(root: string): string[] {
  return knowledgeFiles(root).filter((path) => {
    const text = readFileSync(path, 'utf8');
    return canonicalJson(JSON.parse(text)) !== text;
  });
}
