import { assert } from '@platform/assert-shared/singleton';
import type { TableDef } from '@platform/db-schema-shared/define-table';
import {
  domainsFromTables,
  registerTablesOnFirstUse,
} from '@platform/db-schema-shared/register-tables';
import type { Schema } from '@platform/db-schema-shared/types';
import type { Topic } from '@platform/pubsub-shared/topic';
import { assertDomainTablesAvoidFrameworkNames } from '@platform/sync-engine-shared/assert-domain-tables';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import type {
  Mutation,
  MutationAuthorize,
  MutationRegistry,
} from '@platform/sync-engine-shared/mutations-types';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import type {
  QueryContract,
  QueryRegistry,
} from '@platform/sync-engine-shared/queries-types';
import {
  collectSubscriptionTopics,
  defineTopicMap,
  resolveTopicsByRow,
  type TopicMap,
  type TopicMapEntry,
} from '@platform/sync-engine-shared/topic-map';
import {
  createPuzzlePacksCatalog,
  type PuzzlePacksCatalog,
} from '@platform/turn-game-shared/game-puzzle-packs-catalog';
import {
  createTurnGames,
  type TurnGames,
} from '@platform/turn-game-shared/game-rules';
import type { AccountPrivacyContribution } from './account-privacy';
import { flattenSubs } from './flatten';
import type { ForeignTopicMapEntry, SubManifest } from './manifest';

export type ComposedSubs = {
  readonly turnGames: TurnGames;
  readonly puzzlePacksCatalog: PuzzlePacksCatalog;
  readonly subNames: readonly string[];
  readonly tables: readonly TableDef[];
  readonly tableNames: readonly string[];
  readonly domains: readonly string[];
  readonly ownerOfTable: ReadonlyMap<string, string>;
  readonly schema: Schema;
  readonly queries: QueryRegistry;
  readonly sessionQueries: readonly string[];
  readonly topicMap: TopicMap;
  readonly mutations: () => Promise<MutationRegistry>;
  readonly surfacedMutationNames?: readonly string[] | undefined;
  readonly accountPrivacy: readonly AccountPrivacyContribution[];
  readonly authorizeMutation: MutationAuthorize;
};

function collectTables(subs: readonly SubManifest[]): {
  tables: TableDef[];
  ownerOfTable: Map<string, string>;
} {
  const tables: TableDef[] = [];
  const ownerOfTable = new Map<string, string>();
  for (const sub of subs) {
    for (const table of sub.tables) {
      const owner = ownerOfTable.get(table.name);
      assert.ok(
        owner === undefined,
        `composeSubs: table '${table.name}' is declared by both '${owner ?? ''}' and '${sub.name}' — a table belongs to exactly one sub`
      );
      ownerOfTable.set(table.name, sub.name);
      tables.push(table);
    }
  }
  assertDomainTablesAvoidFrameworkNames([...ownerOfTable.keys()]);
  return { tables, ownerOfTable };
}

function collectSessionQueries(
  subs: readonly SubManifest[]
): readonly string[] {
  const out: string[] = [];
  for (const sub of subs) {
    for (const name of sub.sessionQueries ?? []) {
      assert.ok(
        sub.queries.some((q) => q.name === name),
        `composeSubs: sub '${sub.name}' holds session query '${name}', which it does not define`
      );
      out.push(name);
    }
  }
  return out;
}

function uniqueTopics(
  first: readonly Topic[],
  second: readonly Topic[]
): Topic[] {
  if (second.length === 0) return [...first];
  if (first.length === 0) return [...second];
  return [...new Set([...first, ...second])];
}

function mergeTopicEntry(
  base: TopicMapEntry,
  extra: ForeignTopicMapEntry
): TopicMapEntry {
  const hasBatch =
    base.topicsByRow !== undefined || extra.topicsByRow !== undefined;
  const hasSubscribe =
    base.subscribeTopics !== undefined || extra.subscribeTopics !== undefined;
  return {
    ...base,
    topics: async (row, ctx, db) => {
      const [left, right] = await Promise.all([
        base.topics(row, ctx, db),
        extra.topics(row, ctx, db),
      ]);
      return uniqueTopics(left, right);
    },
    ...(hasBatch
      ? {
          topicsByRow: async (rows, ctx, db) => {
            const dbOpt = db === undefined ? {} : { db };
            const [left, right] = await Promise.all([
              resolveTopicsByRow({ entry: base, rows, ctx, ...dbOpt }),
              resolveTopicsByRow({ entry: extra, rows, ctx, ...dbOpt }),
            ]);
            return rows.map((_, i) =>
              uniqueTopics(left[i] ?? [], right[i] ?? [])
            );
          },
        }
      : {}),
    ...(base.subscribeTopicsForRows || extra.subscribeTopicsForRows
      ? {
          subscribeTopicsForRows: (rows, ctx, held) => {
            const topics = new Set<Topic>();
            const add = (values: readonly Topic[]) => {
              for (const topic of values) topics.add(topic);
            };
            const batch = { rows, ctx, held };
            collectSubscriptionTopics(base, batch, add);
            collectSubscriptionTopics(extra, batch, add);
            return [...topics];
          },
        }
      : {}),
    ...(hasSubscribe
      ? {
          subscribeTopics: (row, ctx, held) =>
            uniqueTopics(
              base.subscribeTopics?.(row, ctx, held) ?? [],
              extra.subscribeTopics?.(row, ctx, held) ?? []
            ),
        }
      : {}),
  };
}

function applyForeignTopics(
  merged: Record<string, TopicMapEntry>,
  subs: readonly SubManifest[],
  ownerOfTable: ReadonlyMap<string, string>
): void {
  for (const sub of subs) {
    for (const [table, extra] of Object.entries(sub.foreignTopics ?? {})) {
      assert.ok(
        ownerOfTable.get(table) !== sub.name,
        `composeSubs: sub '${sub.name}' puts own table '${table}' in foreignTopics — declare it in topicMap`
      );
      const base = merged[table];
      if (base === undefined) continue;
      merged[table] = mergeTopicEntry(base, extra);
    }
  }
}

function collectTopicMap(
  subs: readonly SubManifest[],
  ownerOfTable: ReadonlyMap<string, string>
): TopicMap {
  const merged: Record<string, TopicMapEntry> = {};
  for (const sub of subs) {
    for (const [table, entry] of Object.entries(sub.topicMap)) {
      if (entry === undefined) continue;
      assert.ok(
        ownerOfTable.get(table) === sub.name,
        `composeSubs: sub '${sub.name}' maps topics for table '${table}', which it does not declare`
      );
      merged[table] = entry;
    }
  }
  applyForeignTopics(merged, subs, ownerOfTable);
  return defineTopicMap(merged);
}

function collectQueries(subs: readonly SubManifest[]): QueryRegistry {
  const all: QueryContract[] = [];
  for (const sub of subs) {
    all.push(...sub.queries);
  }
  return queryRegistry(all);
}

async function loadMutations(
  subs: readonly SubManifest[]
): Promise<MutationRegistry> {
  const loaded = await Promise.all(subs.map((sub) => sub.mutations()));
  const all: Mutation<unknown>[] = [];
  for (const group of loaded) {
    all.push(...group);
  }
  return mutationRegistry(all);
}

function verifyPrivacyTables(sub: SubManifest): void {
  const classified = [
    ...(sub.accountPrivacy?.tables ?? []),
    ...Object.keys(sub.privacyExclusions ?? {}),
  ];
  const names = new Set(classified);
  assert.ok(
    names.size === classified.length &&
      names.size === sub.tables.length &&
      sub.tables.every((table) => names.has(table.name)),
    `composeSubs: declare exactly one privacy disposition per table in '${sub.name}'`
  );
}

function collectPrivacy(
  subs: readonly SubManifest[]
): readonly AccountPrivacyContribution[] {
  const accountPrivacy = subs.flatMap((sub) =>
    sub.accountPrivacy === undefined ? [] : [sub.accountPrivacy]
  );
  const categories = new Set<string>();
  for (const { name } of accountPrivacy) {
    assert.nonEmptyString(name, 'A privacy category must be named');
    assert.ok(
      !categories.has(name),
      `composeSubs: duplicate privacy category '${name}'`
    );
    categories.add(name);
  }
  if (subs.some((sub) => sub.accountPrivacyGuard !== undefined)) {
    for (const sub of subs) verifyPrivacyTables(sub);
  }
  return accountPrivacy;
}

export function composeSubs(roots: readonly SubManifest[]): ComposedSubs {
  const subs = flattenSubs(roots, 'composeSubs');
  const { tables, ownerOfTable } = collectTables(subs);
  const schema = registerTablesOnFirstUse(tables);
  let pending: Promise<MutationRegistry> | null = null;
  const accountPrivacy = collectPrivacy(subs);
  const guards = subs.flatMap((sub) =>
    sub.accountPrivacyGuard === undefined
      ? []
      : [sub.accountPrivacyGuard(accountPrivacy)]
  );
  return {
    turnGames: createTurnGames(subs.flatMap((sub) => sub.turnGames ?? [])),
    puzzlePacksCatalog: createPuzzlePacksCatalog(
      subs.flatMap((sub) => sub.puzzlePacksCatalog ?? [])
    ),
    subNames: subs.map((sub) => sub.name),
    accountPrivacy,
    authorizeMutation: async (ctx) => {
      for (const guard of guards) await guard(ctx);
    },
    tables,
    tableNames: tables.map((table) => table.name).sort(),
    domains: domainsFromTables(tables),
    ownerOfTable,
    schema,
    queries: collectQueries(subs),
    sessionQueries: collectSessionQueries(subs),
    topicMap: collectTopicMap(subs, ownerOfTable),
    mutations: () => {
      if (pending === null) {
        const load = loadMutations(subs).catch((error: unknown) => {
          if (pending === load) pending = null;
          throw error;
        });
        pending = load;
      }
      return pending;
    },
  };
}
