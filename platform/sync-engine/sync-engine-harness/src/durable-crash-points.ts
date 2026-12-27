import { assert } from '@platform/assert-shared/singleton';
import { interceptSql } from '@platform/sql-client-shared/fault-injecting-sql-client';
import type {
  PreparedStatement,
  SqlClient,
  SqlTransactionMode,
} from '@platform/sql-client-shared/interface';
import type { Sql } from '@platform/sql-shared/sql';
import type { EdgeFaultController } from './edge-faults';
import { HarnessProcessDied } from './harness-process-died';

export type CrashMoment = 'beforeCommit' | 'afterCommit';

type DurableCrashArm = {
  readonly at: number;
  readonly when: CrashMoment;
};

export type DurableBoundary = {
  readonly index: number;
  readonly kind: 'statement' | 'transaction';
  readonly writes: readonly string[];
};

export type DurableCrash = {
  readonly clientId: string;
  readonly boundary: DurableBoundary;
  readonly when: CrashMoment;
};

export type DurableCrashPointController<B> = {
  readonly track: (clientId: string) => void;
  readonly tracks: (clientId: string) => boolean;
  readonly arm: (clientId: string, arm: DurableCrashArm) => void;
  readonly boundaries: (clientId: string) => readonly DurableBoundary[];
  readonly crashes: () => readonly DurableCrash[];
  readonly onKill: (listener: (clientId: string) => void) => void;
  readonly wrap: (
    clientId: string,
    raw: SqlClient,
    storage: B,
    localWrites?: EdgeFaultController
  ) => SqlClient;
  readonly storage: (clientId: string) => B | undefined;
};

const WRITE_RE =
  /^\s*(?:WITH\b[\s\S]*?\)\s*)?(INSERT(?:\s+OR\s+\w+)?\s+INTO|REPLACE\s+INTO|UPDATE|DELETE\s+FROM|CREATE\s+(?:UNIQUE\s+)?(?:TABLE|INDEX|TRIGGER|VIEW)(?:\s+IF\s+NOT\s+EXISTS)?|DROP\s+(?:TABLE|INDEX|TRIGGER|VIEW)(?:\s+IF\s+EXISTS)?|ALTER\s+TABLE|PRAGMA\s+user_version\s*=)\s*["`]?(\w*)/i;

function classifyWrite(text: string): string | null {
  const match = WRITE_RE.exec(text);
  if (match === null) return null;
  const firstWord = (match[1] ?? '').trim().split(/\s+/)[0] ?? '';
  const verb = firstWord.toLowerCase();
  if (verb === 'pragma') return 'pragma user_version';
  return `${verb} ${match[2] ?? ''}`.trim();
}

type ClientState = {
  arm: DurableCrashArm | null;
  readonly log: DurableBoundary[];
};

type Generation = {
  readonly clientId: string;
  readonly localWrites: EdgeFaultController | undefined;
  dead: boolean;
};

type Ctx = {
  readonly state: (clientId: string) => ClientState;
  readonly kill: (
    gen: Generation,
    boundary: DurableBoundary,
    when: CrashMoment
  ) => void;
};

function alive(gen: Generation): void {
  if (gen.dead) throw new HarnessProcessDied(gen.clientId);
}

function noteWrite(writes: string[], text: string): boolean {
  const label = classifyWrite(text);
  if (label === null) return false;
  if (!writes.includes(label)) writes.push(label);
  return true;
}

function transactionScope(
  gen: Generation,
  tx: SqlClient,
  writes: string[]
): SqlClient {
  assert.nonEmptyString(
    gen.clientId,
    'transaction scope clientId must be non-empty'
  );
  return interceptSql(tx, (statements, run) => {
    alive(gen);
    for (const statement of statements) noteWrite(writes, statement.sql);
    return run();
  });
}

type Engine = {
  readonly ctx: Ctx;
  readonly gen: Generation;
  readonly inner: SqlClient;
};

async function durableTransaction<T>(
  on: Engine,
  kind: DurableBoundary['kind'],
  fn: (tx: SqlClient) => Promise<T>,
  mode?: SqlTransactionMode
): Promise<T> {
  const { ctx, gen, inner } = on;
  alive(gen);
  const { clientId, localWrites } = gen;
  let killAfter: DurableBoundary | null = null;
  let localWrite: DurableBoundary | null = null;
  const result = await inner.transaction(async (tx) => {
    alive(gen);
    const writes: string[] = [];
    const value = await fn(transactionScope(gen, tx, writes));
    if (writes.length === 0) return value;
    if (localWrites && !writes.includes('insert sync_engine_mutations'))
      return value;
    const s = ctx.state(clientId);
    const entry: DurableBoundary = {
      index: s.log.length + 1,
      kind,
      writes,
    };
    s.log.push(entry);
    const arm = s.arm?.at === entry.index ? s.arm : null;
    if (
      arm?.when === 'beforeCommit' ||
      localWrites?.takeCrash(clientId, 'beforeNextLocalWriteCommit')
    ) {
      ctx.kill(gen, entry, 'beforeCommit');
      throw new HarnessProcessDied(clientId);
    }
    if (arm?.when === 'afterCommit') {
      gen.dead = true;
      killAfter = entry;
    } else if (localWrites) localWrite = entry;
    return value;
  }, mode);
  if (
    localWrite &&
    localWrites?.takeCrash(clientId, 'afterNextLocalWriteCommit')
  )
    killAfter = localWrite;
  if (killAfter !== null) {
    ctx.kill(gen, killAfter, 'afterCommit');
    throw new HarnessProcessDied(clientId);
  }
  return result;
}

function wrapClient(ctx: Ctx, gen: Generation, inner: SqlClient): SqlClient {
  const on: Engine = { ctx, gen, inner };
  const single = <T>(
    text: string,
    direct: () => Promise<T>,
    inTx: (tx: SqlClient) => Promise<T>
  ): Promise<T> => {
    alive(gen);
    if (gen.localWrites || classifyWrite(text) === null) return direct();
    return durableTransaction(on, 'statement', inTx);
  };
  return {
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    query: (q) =>
      single(
        q.sql,
        () => inner.query(q),
        (tx) => tx.query(q)
      ),
    run: (q) =>
      single(
        q.sql,
        () => inner.run(q),
        (tx) => tx.run(q)
      ),
    prepare: <T extends Record<string, unknown>>(
      q: Sql<T>
    ): PreparedStatement<T> => {
      const prepared = inner.prepare(q);
      return {
        query: (params) =>
          single(
            q.sql,
            () => prepared.query(params),
            (tx) => tx.prepare(q).query(params)
          ),
        run: (params) =>
          single(
            q.sql,
            () => prepared.run(params),
            (tx) => tx.prepare(q).run(params)
          ),
      };
    },
    transaction: (fn, mode) => {
      const faults = gen.localWrites;
      if (
        !gen.dead &&
        faults &&
        !faults.recorder.active() &&
        !faults.hasAnyArm()
      )
        return inner.transaction(fn, mode);
      return durableTransaction(on, 'transaction', fn, mode);
    },
  };
}

export function createDurableCrashPointController<
  B,
>(): DurableCrashPointController<B> {
  const states = new Map<string, ClientState>();
  const tracked = new Set<string>();
  const storages = new Map<string, B>();
  const crashes: DurableCrash[] = [];
  const listeners: ((clientId: string) => void)[] = [];
  const state = (clientId: string): ClientState => {
    let found = states.get(clientId);
    if (found === undefined) {
      found = { arm: null, log: [] };
      states.set(clientId, found);
    }
    return found;
  };
  const ctx: Ctx = {
    state,
    kill: (gen, boundary, when) => {
      gen.dead = true;
      state(gen.clientId).arm = null;
      crashes.push({ clientId: gen.clientId, boundary, when });
      for (const listener of listeners) listener(gen.clientId);
    },
  };
  return {
    track: (clientId) => {
      tracked.add(clientId);
      state(clientId);
    },
    tracks: (clientId) => tracked.has(clientId),
    arm: (clientId, arm) => {
      tracked.add(clientId);
      state(clientId).arm = arm;
    },
    boundaries: (clientId) => [...(states.get(clientId)?.log ?? [])],
    crashes: () => [...crashes],
    onKill: (listener) => {
      listeners.push(listener);
    },
    wrap: (clientId, raw, storage, localWrites) => {
      storages.set(clientId, storage);
      return wrapClient(ctx, { clientId, localWrites, dead: false }, raw);
    },
    storage: (clientId) => storages.get(clientId),
  };
}
