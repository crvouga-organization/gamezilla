import {
  insertRow,
  selectColumns,
} from '@platform/db-schema-harness/probe-statements';
import type { World } from '@platform/db-schema-harness/reconcile-world-model';
import { buildChain } from '@platform/db-schema-harness/schema-chain';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import type { Reconcile, SchemaStore } from './catalog-store';
import { openPostgresSchema, openSqliteSchema } from './catalog-store';
import type { Schedule } from './postgres-cluster';
import { scheduleOn } from './postgres-cluster';
import { LOCKED } from './sqlite-device';
import type { RowFacts, SchemaLedger, SchemaRule } from './stored-schema';
import {
  breakSchemaRule,
  judgeSchema,
  openSchemaLedger,
  rememberWorking,
  sameShape,
} from './stored-schema';

export type SchemaArgs = Pick<World, 'engine'> & {
  readonly mutations: Parameters<typeof buildChain>[0];
};

export type SchemaParts = {
  readonly reconcileOf?: (reconcile: Reconcile) => Reconcile;
};

export type SchemaWorld = {
  readonly args: SchemaArgs;
  readonly store: SchemaStore;
  readonly reconcile: Reconcile;
  readonly ledger: SchemaLedger;
  readonly tally: {
    running: number;
    failed: number;
    unclear: number;
    faults: number;
    rows: number;
  };
  readonly schedule: Schedule;
};

export function startSchema(
  session: Session,
  args: SchemaArgs,
  { reconcileOf }: SchemaParts
): SchemaWorld {
  const schedule = scheduleOn(session);
  const store =
    args.engine === 'postgres'
      ? openPostgresSchema(schedule)
      : openSqliteSchema(schedule);
  session.onDispose(() => store.close());
  return {
    args,
    store,
    reconcile: reconcileOf?.(store.reconcile) ?? store.reconcile,
    ledger: openSchemaLedger(declarableChain(args.mutations)),
    tally: { running: 0, failed: 0, unclear: 0, faults: 0, rows: 0 },
    schedule,
  };
}

type Mutations = SchemaArgs['mutations'];

function canBeDeclared(mutations: Mutations): boolean {
  try {
    return buildChain(mutations).length > 0;
  } catch {
    return false;
  }
}

function declarableChain(mutations: Mutations) {
  const kept: Mutations[number][] = [];
  for (const mutation of mutations)
    if (canBeDeclared([...kept, mutation])) kept.push(mutation);
  return buildChain(kept);
}

const INJECTED = /^57014$|^SQLITE_IOERR$/;

function codeOf(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String(error.code)
    : '';
}

type Finished = 'done' | 'failed' | 'unclear';

function onServer(
  world: SchemaWorld,
  server: number,
  body: (client: SqlClient) => Promise<void>,
  finished: (how: Finished, error: unknown) => void
): void {
  const { tally, store, schedule } = world;
  tally.running += 1;
  const attempt = async (): Promise<void> => {
    const connection = store.connect(server);
    try {
      await body(await connection.client);
      finished('done', null);
    } catch (error) {
      const isKnown = connection.isReachable();
      tally[isKnown ? 'failed' : 'unclear'] += 1;
      finished(isKnown ? 'failed' : 'unclear', error);
    }
    await connection.close();
  };
  schedule(() => {
    void attempt().finally(() => {
      tally.running -= 1;
    });
  });
}

function isRefusedAsTooOld(
  { ledger: { started } }: SchemaWorld,
  version: number,
  error: unknown
): boolean {
  return (
    String(error).includes('reconcile drift') &&
    [...started].some((other) => other > version)
  );
}

export function startServer(
  world: SchemaWorld,
  server: number,
  version: number,
  rule: SchemaRule = 'known-reason'
): void {
  const { ledger, reconcile, store } = world;
  const schema = ledger.chain[version]?.schema;
  if (schema === undefined) return;
  ledger.started.add(version);
  onServer(
    world,
    server,
    (client) => reconcile(client, schema),
    (how, error) => {
      if (how === 'done') {
        ledger.completed.add(version);
        rememberWorking(ledger, store.indexesNow());
      }
      if (
        how === 'failed' &&
        !INJECTED.test(codeOf(error)) &&
        !isRefusedAsTooOld(world, version, error)
      )
        breakSchemaRule(
          ledger,
          rule,
          `version ${String(version)} could not start: ${codeOf(error)} ${String(error)}`
        );
    }
  );
}

function columnsOf({ ledger }: SchemaWorld, version: number) {
  return ledger.chain[version]?.tables[0]?.columns ?? [];
}

export function writeRow(
  world: SchemaWorld,
  server: number,
  version: number
): void {
  const { ledger, tally } = world;
  tally.rows += 1;
  const id = `row-${String(tally.rows)}`;
  const facts: RowFacts = Object.fromEntries(
    columnsOf(world, version).map(({ name, type }) => [
      name,
      type === 'integer' ? tally.rows : `${name} of ${id}`,
    ])
  );
  onServer(
    world,
    server,
    async (client) => {
      await client.run(insertRow({ id, ...facts }));
    },
    (how, error) => {
      if (how !== 'failed')
        ledger.written.set(id, {
          facts,
          acknowledged: how === 'done',
        });
      else reportUse(world, version, error);
    }
  );
}

function reportUse(world: SchemaWorld, version: number, error: unknown): void {
  if (INJECTED.test(codeOf(error))) return;
  if (!world.ledger.completed.has(version)) return;
  breakSchemaRule(
    world.ledger,
    'live-versions-work',
    `version ${String(version)} is live and got ${codeOf(error)} ${String(error)}`
  );
}

export function readRows(
  world: SchemaWorld,
  server: number,
  version: number
): void {
  const names = ['id', ...columnsOf(world, version).map(({ name }) => name)];
  onServer(
    world,
    server,
    async (client) => {
      await client.query(selectColumns(names));
    },
    (how, error) => {
      if (how === 'failed') reportUse(world, version, error);
    }
  );
}

export async function judgeStored({
  store,
  ledger,
}: SchemaWorld): Promise<void> {
  if (await store.isLocked()) breakSchemaRule(ledger, 'known-reason', LOCKED);
  else judgeSchema(ledger, await store.stored());
}

export async function finishNewest(
  world: SchemaWorld,
  untilIdle: () => Promise<void>
): Promise<void> {
  const { ledger, store } = world;
  const newest = Math.max(0, ...ledger.started);
  startServer(world, 0, newest, 'can-be-finished');
  await untilIdle();
  if (await store.isLocked()) return;
  const before = await store.stored();
  startServer(world, 1, newest, 'can-be-finished');
  await untilIdle();
  if (!sameShape(before, await store.stored()))
    breakSchemaRule(
      ledger,
      'second-run-changes-nothing',
      `version ${String(newest)} changed the schema again`
    );
  await judgeStored(world);
}
