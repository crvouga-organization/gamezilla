// @io-wall-ok filesystem dynamic

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  readWorkspaces,
  workspaceFiles,
  workspaceTier,
} from '@platform/fs-server/workspaces';
import { SOURCE_MUTANTS } from '@platform/outbox-formal-harness/source-mutants';
import { REPOSITORY } from '@product/scenario-catalog-harness/catalog-files';
import * as z from 'zod';
import type { DefectKind, Mutant } from './mutant';
import { SOURCE_EDIT, whyNoEdit } from './mutant';
import { REPRESENTATIVE_MUTANTS } from './representative-mutants';

export type MutantPool = {
  readonly mutants: readonly Mutant[];
  readonly problems: readonly string[];
};

const SCRIPTED = 'tests/scripted-mutants.ts';
const OUTBOX = 'platform/outbox/outbox-shared/src';
const OUTBOX_TESTS = 'platform/outbox/outbox-harness/tests';
const OUTBOX_POOL = 'outbox-formal-harness-ts';

const OTHER_KINDS: Readonly<Record<string, DefectKind>> = {
  'game-session-harness-ts': 'wrong authorization',
  'permissions-shared-ts': 'wrong authorization',
  'db-indexes-root-shared-ts': 'concurrency',
  [OUTBOX_POOL]: 'concurrency',
};

const SCRIPTED_MUTANT = SOURCE_EDIT.extend({
  test: z.string().min(1),
  evidence: z.instanceof(RegExp),
});

function curated(pool: string, mutant: Omit<Mutant, 'kind'>): Mutant {
  return {
    ...mutant,
    id: `${pool}/${mutant.id}`,
    kind: OTHER_KINDS[pool] ?? 'wrong rule',
  };
}

function listed(value: unknown): readonly unknown[] {
  if (typeof value !== 'object' || value === null || !('mutants' in value))
    return [];
  return Array.isArray(value.mutants) ? value.mutants : [];
}

function campaignPoolId(module: object): unknown {
  if (!('campaign' in module)) return undefined;
  const campaign: unknown = module.campaign;
  return typeof campaign === 'object' &&
    campaign !== null &&
    'poolId' in campaign
    ? campaign.poolId
    : undefined;
}

export function scriptedMutants(path: string, module: object): MutantPool {
  const workspace = path.slice(0, -('/' + SCRIPTED).length);
  const poolId = 'poolId' in module ? module.poolId : campaignPoolId(module);
  const entries = Object.values(module).flatMap(listed);
  if (entries.length === 0)
    return { mutants: [], problems: [`${path} exports no mutants`] };
  if (typeof poolId !== 'string' || poolId.length === 0)
    return { mutants: [], problems: [`${path} exports no poolId`] };
  const mutants: Mutant[] = [];
  const problems: string[] = [];
  for (const [index, entry] of entries.entries()) {
    const read = SCRIPTED_MUTANT.safeParse(entry);
    if (read.success) {
      const { test, evidence, ...edit } = read.data;
      mutants.push(
        curated(poolId, {
          ...edit,
          breaks: `${workspace}/${test}: ${evidence.source}`,
        })
      );
    } else
      problems.push(
        `${path}: mutant ${String(index)} is not readable: ${z.prettifyError(read.error)}`
      );
  }
  return { mutants, problems };
}

function outboxMutants(): readonly Mutant[] {
  return SOURCE_MUTANTS.map(({ id, file, search, replace, killedBy }) =>
    curated(OUTBOX_POOL, {
      id,
      file: `${OUTBOX}/${file}`,
      find: search,
      replace,
      breaks: `${OUTBOX_TESTS}/${killedBy.file}: ${killedBy.pattern}`,
    })
  );
}

function sourceOf(file: string): string | null {
  const path = join(REPOSITORY, file);
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
}

export function usablePool(
  candidates: readonly Mutant[],
  read: (file: string) => string | null
): MutantPool {
  const ids = new Set<string>();
  const mutants: Mutant[] = [];
  const problems: string[] = [];
  for (const mutant of candidates) {
    const obstacle = ids.has(mutant.id)
      ? 'its id is taken'
      : whyNoEdit(read(mutant.file), mutant);
    ids.add(mutant.id);
    if (obstacle === null) mutants.push(mutant);
    else problems.push(`${mutant.id}: ${obstacle}`);
  }
  return { mutants, problems };
}

export async function mutantPool(): Promise<MutantPool> {
  const scripted: MutantPool[] = [];
  const files = workspaceFiles(
    readWorkspaces(REPOSITORY).filter(
      (workspace) => workspaceTier(workspace) !== 'apps'
    ),
    SCRIPTED
  ).sort();
  for (const path of files) {
    const module: object = await import(join(REPOSITORY, path));
    scripted.push(scriptedMutants(path, module));
  }
  const { mutants, problems } = usablePool(
    [
      ...scripted.flatMap((pool) => pool.mutants),
      ...outboxMutants(),
      ...REPRESENTATIVE_MUTANTS,
    ],
    sourceOf
  );
  return {
    mutants,
    problems: [...scripted.flatMap((pool) => pool.problems), ...problems],
  };
}
