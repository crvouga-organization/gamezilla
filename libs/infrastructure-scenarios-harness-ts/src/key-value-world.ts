import { breakRule } from '@libs/storage-scenarios-harness-ts/kept-contracts';
import type { Schedule } from '@libs/storage-scenarios-harness-ts/postgres-cluster';
import { scheduleOn } from '@libs/storage-scenarios-harness-ts/postgres-cluster';
import type {
  Engine,
  Store,
  StoreParts,
} from '@libs/storage-scenarios-harness-ts/server-store';
import { openStore } from '@libs/storage-scenarios-harness-ts/server-store';
import type { Prepare } from '@libs/storage-scenarios-harness-ts/sqlite-device';
import { LOCKED } from '@libs/storage-scenarios-harness-ts/sqlite-device';
import { inBackground } from '@libs/storage-scenarios-harness-ts/store-faults';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { KvImplPostgres } from '@pkgs/kv-postgres-shared-ts/impl-postgres';
import type { Kv, KvRecord } from '@pkgs/kv-root-shared-ts/interface';
import { reconcileKvSqlite } from '@pkgs/kv-root-shared-ts/reconcile-sqlite';
import { createNoopLogger } from '@pkgs/logger-shared-ts/logger';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { isTransientConflict } from '@pkgs/sql-client-root-shared-ts/transient-conflict';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { beginWrite, nextTurn } from './register-history';
import type { Answer, ShelfLedger } from './shelf-ledger';
import {
  JOURNAL,
  judgeAnswer,
  judgeContents,
  noteOutcome,
  openShelfLedger,
  SHELVES,
} from './shelf-ledger';

export type ShelfArgs = { readonly engine: Engine; readonly callers: number };

export type ShelfParts = StoreParts & {
  readonly kvOf?: (kv: Kv, client: SqlClient) => Kv;
};

export type ShelfWorld = {
  readonly args: ShelfArgs;
  readonly parts: ShelfParts;
  readonly store: Store;
  readonly schedule: Schedule;
  readonly now: () => number;
  readonly ledger: ShelfLedger;
  readonly tally: {
    running: number;
    faults: number;
    marks: number;
    reads: number;
    answers: Record<Answer, number>;
  };
};

const MOST_CALLERS = 3;
const LOGGER = createNoopLogger();
const MARK = asKeyword('shelf/mark');
const JOURNAL_KEY = asKeyword(JOURNAL);
const SHELF_KEYS = SHELVES.map((name) => asKeyword(name));

class GaveUp extends Error {
  override readonly name = 'GaveUp';
}

function prepareFor(engine: Engine): Prepare {
  return engine === 'sqlite'
    ? reconcileKvSqlite
    : (sqlClient) => KvImplPostgres.reconcile({ sqlClient, logger: LOGGER });
}

export async function startShelf(
  session: Session,
  args: ShelfArgs,
  parts: ShelfParts
): Promise<ShelfWorld> {
  assert.ok(
    args.callers >= 2 && args.callers <= MOST_CALLERS,
    'two or three callers use the shelf'
  );
  const schedule = scheduleOn(session);
  const store = await openStore(
    { engine: args.engine, prepare: prepareFor(args.engine), session, parts },
    schedule
  );
  session.onDispose(() => store.close());
  return {
    args,
    parts,
    store,
    schedule,
    now: session.ports.clock.now,
    ledger: openShelfLedger(),
    tally: {
      running: 0,
      faults: 0,
      marks: 0,
      reads: 0,
      answers: { done: 0, refused: 0, unclear: 0 },
    },
  };
}

type Way = 'plain' | 'transaction';

const FAIR_CODES: Readonly<Record<Way, readonly string[]>> = {
  plain: ['SQLITE_IOERR'],
  transaction: ['SQLITE_IOERR', '23505'],
};

function isFair(error: unknown, way: Way): boolean {
  if (error instanceof GaveUp || isTransientConflict(error)) return true;
  if (!(error instanceof Error && 'code' in error)) return false;
  return FAIR_CODES[way].includes(String(error.code));
}

type Tried<T> = { readonly answer: Answer; readonly value: T | null };

async function attempt<T>(
  { store, parts, now, ledger, tally }: ShelfWorld,
  { caller, way }: { readonly caller: number; readonly way: Way },
  body: (kv: Kv) => Promise<T>
): Promise<Tried<T>> {
  const { client, isReachable } = store.connectionOf(caller);
  const settle = (answer: Answer, value: T | null): Tried<T> => {
    tally.answers[answer] += 1;
    return { answer, value };
  };
  try {
    const connected = await client;
    const kv = new KvImplPostgres(connected, now);
    return settle('done', await body(parts.kvOf?.(kv, connected) ?? kv));
  } catch (error) {
    if (!isReachable()) return settle('unclear', null);
    if (!isFair(error, way))
      breakRule(ledger.findings, 'accepted', `a caller got: ${String(error)}`);
    return settle('refused', null);
  }
}

function nextMark({ tally }: ShelfWorld): string {
  tally.marks += 1;
  return `mark-${String(tally.marks)}`;
}

function keyOf(shelf: number): (typeof SHELF_KEYS)[number] {
  const key = SHELF_KEYS[shelf];
  assert.defined(key, `there is no shelf ${String(shelf)}`);
  return key;
}

function change(
  world: ShelfWorld,
  caller: number,
  what: {
    readonly shelves: readonly number[];
    readonly value: string | null;
    readonly way: Way;
  },
  body: (kv: Kv) => Promise<void>
): void {
  const { ledger } = world;
  const placed = what.shelves.map((shelf) => {
    const key = keyOf(shelf);
    const by = `caller-${String(caller)}`;
    const value = what.value;
    return { key, write: beginWrite(ledger.registers, key, { by, value }) };
  });
  if (placed.length > 1) ledger.together.push(placed);
  inBackground(world, async () => {
    const { answer } = await attempt(world, { caller, way: what.way }, body);
    noteOutcome(ledger, placed, answer);
  });
}

function recordOf(mark: string): KvRecord {
  return { [MARK]: mark };
}

export function put(world: ShelfWorld, caller: number, shelf: number): void {
  const value = nextMark(world);
  change(world, caller, { shelves: [shelf], value, way: 'plain' }, (kv) =>
    kv.put(keyOf(shelf), recordOf(value))
  );
}

export function remove(world: ShelfWorld, caller: number, shelf: number): void {
  change(world, caller, { shelves: [shelf], value: null, way: 'plain' }, (kv) =>
    kv.zap(keyOf(shelf))
  );
}

export function putTogether(
  world: ShelfWorld,
  caller: number,
  shelves: readonly number[],
  ending: 'commit' | 'give-up'
): void {
  const value = nextMark(world);
  change(world, caller, { shelves, value, way: 'transaction' }, (kv) =>
    kv.tx(async (tx) => {
      for (const shelf of shelves) await tx.put(keyOf(shelf), recordOf(value));
      if (ending === 'give-up') throw new GaveUp('the caller gave up');
    })
  );
}

function markIn(record: KvRecord | null): string | null {
  const mark = record?.[MARK];
  return typeof mark === 'string' ? mark : null;
}

export function append(world: ShelfWorld, caller: number): void {
  const entry = nextMark(world);
  const { entries } = world.ledger;
  inBackground(world, async () => {
    const { answer } = await attempt(
      world,
      { caller, way: 'transaction' },
      (kv) =>
        kv.tx(async (tx) => {
          const before = markIn(await tx.get(JOURNAL_KEY));
          await tx.put(
            JOURNAL_KEY,
            recordOf(before === null ? entry : `${before} ${entry}`)
          );
        })
    );
    entries.set(entry, answer);
  });
}

export function read(world: ShelfWorld, caller: number, shelf: number): void {
  const { ledger, tally } = world;
  const key = keyOf(shelf);
  const since = nextTurn(ledger.registers);
  inBackground(world, async () => {
    const { answer, value } = await attempt(
      world,
      { caller, way: 'plain' },
      async (kv) => markIn(await kv.get(key))
    );
    if (answer !== 'done') return;
    tally.reads += 1;
    const until = nextTurn(ledger.registers);
    judgeAnswer(ledger, { key, value, since, until });
  });
}

const STORED = sql<{
  key: string;
  value: unknown;
}>`SELECT key, value FROM kv WHERE deleted_at IS NULL`;

function parsed(value: unknown): unknown {
  return typeof value === 'string' ? JSON.parse(value) : value;
}

function storedMark(value: unknown): string {
  const record = parsed(value);
  const mark: unknown =
    typeof record === 'object' && record !== null
      ? Reflect.get(record, MARK)
      : null;
  return typeof mark === 'string' ? mark : 'a record that nobody can read';
}

export async function judgeShelf({ store, ledger }: ShelfWorld): Promise<void> {
  if (await store.isLocked()) {
    breakRule(ledger.findings, 'answered', LOCKED);
    return;
  }
  const rows = await store.committed(STORED);
  judgeContents(
    ledger,
    new Map(rows.map(({ key, value }) => [key, storedMark(value)]))
  );
}
