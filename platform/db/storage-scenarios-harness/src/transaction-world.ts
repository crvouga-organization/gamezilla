import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { isTransientConflict } from '@platform/sql-client-shared/transient-conflict';
import sql from '@platform/sql-shared/sql';
import {
  createFaultRecorder,
  type FaultRecorder,
} from '@platform/test-runtime-shared/fault-sites';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { createBankTables } from './fixture-tables';
import type { Schedule } from './postgres-cluster';
import { scheduleOn } from './postgres-cluster';
import type { Engine, Store, StoreParts } from './server-store';
import { openStore } from './server-store';
import { LOCKED } from './sqlite-device';
import { inBackground } from './store-faults';
import type { Answer, Contents, Ledger, Work } from './transaction-ledger';
import {
  judgeCommitted,
  judgeReader,
  nextTurn,
  noteAnswer,
  noteAsked,
  openLedger,
  reportBroken,
} from './transaction-ledger';
import type { BalanceRow, EntryRow, HowToCommit } from './transaction-work';
import {
  carryOut,
  contentsOf,
  modeOf,
  readPlainly,
  readSnapshot,
  WorkRefused,
} from './transaction-work';

export type BankArgs = { readonly engine: Engine; readonly callers: number };

export type BankWorld = {
  readonly args: BankArgs;
  readonly store: Store;
  readonly ledger: Ledger;
  readonly schedule: Schedule;
  readonly faults: FaultRecorder;
  readonly tally: {
    running: number;
    attempts: number;
    reads: number;
    faults: number;
  };
};

export async function startBank(
  session: Session,
  args: BankArgs,
  parts: StoreParts
): Promise<BankWorld> {
  assert.positive(args.callers, 'somebody has to ask');
  const schedule = scheduleOn(session);
  const store = await openStore(
    { engine: args.engine, prepare: createBankTables, session, parts },
    schedule
  );
  session.onDispose(() => store.close());
  return {
    args,
    store,
    ledger: openLedger(),
    schedule,
    faults: createFaultRecorder(),
    tally: { running: 0, attempts: 0, reads: 0, faults: 0 },
  };
}

const DEFINITE = /^23|^SQLITE_(?:CONSTRAINT|IOERR)/;

function codeOf(error: unknown): string {
  if (typeof error !== 'object' || error === null || !('code' in error))
    return '';
  return String(error.code);
}

function answerFor(error: unknown, isReachable: boolean): Answer | null {
  if (!isReachable) return 'unclear';
  return error instanceof WorkRefused ||
    isTransientConflict(error) ||
    DEFINITE.test(codeOf(error))
    ? 'refused'
    : null;
}

type Tried<T> = { readonly value: T } | { readonly answer: Answer };

async function attempt<T>(
  { store, ledger }: BankWorld,
  caller: number,
  body: (client: SqlClient) => Promise<T>
): Promise<Tried<T>> {
  const { client, isReachable } = store.connectionOf(caller);
  try {
    return { value: await body(await client) };
  } catch (error) {
    const answer = answerFor(error, isReachable());
    if (answer === null)
      reportBroken(ledger, 'known-reason', `${codeOf(error)} ${String(error)}`);
    return { answer: answer ?? 'unclear' };
  }
}

export function ask(
  world: BankWorld,
  caller: number,
  work: Work,
  how: HowToCommit
): void {
  noteAsked(world.ledger, work);
  inBackground(world, async () => {
    const tried = await attempt(world, caller, (client) =>
      client.transaction((tx) => {
        world.tally.attempts += 1;
        return carryOut(tx, work, {
          attempt: `attempt-${String(world.tally.attempts)}`,
          how,
        });
      }, modeOf(how))
    );
    noteAnswer(world.ledger, work, 'answer' in tried ? tried.answer : 'done');
  });
}

export function look(
  world: BankWorld,
  caller: number,
  how: 'snapshot' | 'plain'
): void {
  const since = nextTurn(world.ledger);
  inBackground(world, async () => {
    const seen = await attempt<Contents>(world, caller, (client) =>
      how === 'snapshot' ? readSnapshot(client) : readPlainly(client)
    );
    world.tally.reads += 1;
    if ('value' in seen) judgeReader(world.ledger, seen.value, since);
  });
}

const BALANCES = sql<BalanceRow>`SELECT name, balance FROM accounts`;
const ENTRIES = sql<EntryRow>`SELECT attempt, work, source, target, amount FROM entries`;

export async function judgeStore({ store, ledger }: BankWorld): Promise<void> {
  if (await store.isLocked()) reportBroken(ledger, 'next-one-runs', LOCKED);
  else
    judgeCommitted(
      ledger,
      contentsOf(
        await store.committed(BALANCES),
        await store.committed(ENTRIES)
      )
    );
}

export function nextWorkId({ ledger }: BankWorld): string {
  return `work-${String(ledger.asked.size + 1)}`;
}
