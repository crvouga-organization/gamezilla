import { Database, type SQLQueryBindings } from 'bun:sqlite';
import type { AppAround } from '@platform/browser-database-scenarios-harness/browser-world';
import type {
  Kept,
  KeptRow,
} from '@platform/browser-database-scenarios-harness/kept-rows';
import {
  ROWS,
  WORK_TABLE,
} from '@platform/browser-database-scenarios-harness/kept-rows';
import { createQuota } from '@platform/browser-model-harness/browser-faults';
import type {
  BrowserThread,
  ThreadHost,
} from '@platform/browser-model-harness/browser-thread';
import { startThread } from '@platform/browser-model-harness/browser-thread';
import type {
  EncodedSqlParam,
  NativeSqliteExecuteResult,
  NativeSqlitePlugin,
} from '@platform/device-capacitor-client/wall-capacitor-sqlite';
import type { FaultRecorder } from '@platform/test-runtime-shared/fault-sites';
import { createFaultSlot } from '@platform/test-runtime-shared/fault-sites';

const ANY_GROWTH = 1;
const STAYS_IN_MEMORY = /^(?:BEGIN|ROLLBACK|SAVEPOINT|RELEASE)\b/;
const DONE = { ok: true } as const;
const NOTHING: Kept = { state: 'absent', rows: [] };

export type NativeApp = AppAround & {
  readonly pluginFor: (page: BrowserThread) => NativeSqlitePlugin;
  readonly thread: () => BrowserThread;
  readonly kept: () => Kept;
  readonly restart: () => void;
  readonly restarts: () => number;
  readonly troubles: ReturnType<typeof nativeTroubles>;
};

export type NativeHabits = {
  readonly goesOnAfterFailure?: boolean;
  readonly callMs?: number;
};

type Process = {
  readonly thread: BrowserThread;
  handle: Database | null;
  hasFailed: boolean;
};

function isEncodedParam(value: unknown): value is EncodedSqlParam {
  return typeof value === 'object' && value !== null && 't' in value;
}

function boundParams(paramsJson: string): SQLQueryBindings[] {
  const params: unknown = JSON.parse(paramsJson);
  if (!Array.isArray(params) || !params.every(isEncodedParam))
    throw new Error('SQL parameters must be a JSON array');
  return params.map((param) => {
    if (param.t === 'n') return null;
    return param.t === 'u' ? Uint8Array.fromBase64(param.v) : param.v;
  });
}

function nativeTroubles(recorder: FaultRecorder) {
  const statement = createFaultSlot<true>(recorder);
  const opening = createFaultSlot<true>(recorder);
  const room = createQuota(
    'storageIsFull',
    () => 0,
    Number.POSITIVE_INFINITY,
    recorder
  );
  const refusal = {
    action: 'statementFails',
    args: (at: number) => [0, at],
  };
  const closed = { action: 'databaseStaysClosed', args: [0] };
  return {
    isStatementPending: () => statement.pending() !== null,
    isOpeningPending: () => opening.pending() !== null,
    failStatement: (thenMs: number, at: number) =>
      statement.expect(true, { ...refusal, args: () => [thenMs, at] }, at),
    failOpening: (thenMs: number) =>
      opening.expect(true, { ...closed, args: [thenMs] }),
    limitTo: room.limitTo,
    isFull: () => room.refuses(ANY_GROWTH),
    isAnyAhead: () =>
      statement.pending() !== null ||
      opening.pending() !== null ||
      room.isLimited(),
    takeStatement: () => {
      if (statement.pending() === null)
        statement.offer('statementFails', [refusal]);
      const failure = statement.take();
      failure?.fire();
      return failure !== null;
    },
    takeOpening: () => {
      if (opening.pending() === null)
        opening.offer('databaseStaysClosed', [closed]);
      const failure = opening.take();
      failure?.fire();
      return failure !== null;
    },
    calm: () => {
      statement.calm();
      opening.calm();
      room.limitTo(null);
    },
  };
}

function rowsIn(file: Database): readonly KeptRow[] {
  const [table] = file.query(WORK_TABLE.sql).all();
  return table === undefined ? [] : file.query<KeptRow, []>(ROWS.sql).all();
}

function undo(file: Database): void {
  if (file.inTransaction) file.run('ROLLBACK');
}

function createDisk(host: ThreadHost) {
  const disk: { file: Database | null; isChanged: boolean; kept: Kept } = {
    file: null,
    isChanged: false,
    kept: NOTHING,
  };
  const look = (): Kept => {
    const { file } = disk;
    if (file === null || file.inTransaction || !disk.isChanged)
      return disk.kept;
    disk.isChanged = false;
    disk.kept = { state: 'readable', rows: rowsIn(file) };
    return disk.kept;
  };
  const remove = (): void => {
    disk.file?.close();
    disk.file = null;
    disk.kept = NOTHING;
  };
  host.session.onDispose(remove);
  return {
    look,
    remove,
    changed: () => {
      disk.isChanged = true;
    },
    open: () => {
      disk.file ??= new Database(':memory:');
      disk.isChanged = true;
      return disk.file;
    },
    isInTransaction: () => disk.file?.inTransaction ?? false,
  };
}

type Disk = ReturnType<typeof createDisk>;
type Troubles = NativeApp['troubles'];

function perform(
  file: Database,
  troubles: Troubles,
  sql: string,
  { params, isQuery }: { params: SQLQueryBindings[]; isQuery: boolean }
): NativeSqliteExecuteResult {
  const usesStorage = !STAYS_IN_MEMORY.test(sql);
  if (usesStorage && troubles.takeStatement()) {
    undo(file);
    throw new Error('disk I/O error');
  }
  const saves = sql === 'COMMIT' || !(isQuery || file.inTransaction);
  if (usesStorage && saves && troubles.isFull()) {
    undo(file);
    throw new Error('database or disk is full');
  }
  if (isQuery) return { rows: file.query(sql).all(...params) };
  const { changes, lastInsertRowid } = file.query(sql).run(...params);
  return { changes, lastInsertRowid: Number(lastInsertRowid) };
}

function nativeCalls(
  process: () => Process,
  { disk, troubles }: { readonly disk: Disk; readonly troubles: Troubles },
  { goesOnAfterFailure = false }: NativeHabits
) {
  const close = (): void => {
    const current = process();
    if (current.handle !== null) undo(current.handle);
    current.handle = null;
    current.hasFailed = false;
  };
  const open = (): void => {
    const current = process();
    if (current.handle !== null) return;
    if (troubles.takeOpening()) throw new Error('unable to open database file');
    current.handle = disk.open();
  };
  const refuseAfterFailure = ({ hasFailed }: Process, role: Role): void => {
    if (hasFailed && role === 'goes on' && !goesOnAfterFailure)
      throw new Error('An earlier statement of this transaction failed');
  };
  return {
    open,
    close,
    reset: () => {
      close();
      disk.remove();
      open();
    },
    execute: (
      sql: string,
      paramsJson: string,
      isQuery: boolean
    ): NativeSqliteExecuteResult => {
      const current = process();
      const params = boundParams(paramsJson);
      const file = current.handle;
      if (file === null) throw new Error('SQLite database is not open: app');
      disk.look();
      const role = roleOf(sql);
      const isHurtByFailure = file.inTransaction || current.hasFailed;
      try {
        refuseAfterFailure(current, role);
        const isUndone = current.hasFailed && role === 'ends';
        const statement = isUndone ? 'ROLLBACK' : sql;
        const result = perform(file, troubles, statement, { params, isQuery });
        current.hasFailed &&= role === 'goes on';
        return result;
      } catch (error: unknown) {
        current.hasFailed =
          role === 'ends' ? file.inTransaction : isHurtByFailure;
        throw error;
      } finally {
        disk.changed();
      }
    },
  };
}

type Role = 'ends' | 'goes back' | 'goes on';

function roleOf(sql: string): Role {
  if (sql === 'COMMIT' || sql === 'ROLLBACK') return 'ends';
  return sql.startsWith('ROLLBACK TO ') ? 'goes back' : 'goes on';
}

type Answer<T> = { readonly value: T } | { readonly refusal: Error };

function answerOf<T>(run: () => T): Answer<T> {
  try {
    return { value: run() };
  } catch (error: unknown) {
    return { refusal: new Error(String(error)) };
  }
}

export function startNativeApp(
  host: ThreadHost,
  recorder: FaultRecorder,
  habits: NativeHabits = {}
): NativeApp {
  const start = (count: number): Process => ({
    thread: startThread(host, `app ${String(count)}`),
    handle: null,
    hasFailed: false,
  });
  const { callMs = 0 } = habits;
  const live = { restarts: 0, process: start(0) };
  const disk = createDisk(host);
  const troubles = nativeTroubles(recorder);
  const calls = nativeCalls(() => live.process, { disk, troubles }, habits);
  const ask = <T>(page: BrowserThread, run: () => T): Promise<T> => {
    const { promise, resolve, reject } = Promise.withResolvers<T>();
    live.process.thread.later(() => {
      const answer = answerOf(run);
      page.later(() => {
        if ('value' in answer) resolve(answer.value);
        else reject(answer.refusal);
      }, callMs);
    }, callMs);
    return promise;
  };
  const done = (page: BrowserThread, run: () => void) =>
    ask(page, () => {
      run();
      return DONE;
    });
  return {
    pluginFor: (page) => ({
      open: () => done(page, calls.open),
      close: () => done(page, calls.close),
      reset: () => done(page, calls.reset),
      execute: ({ sql, paramsJson, mode }) =>
        ask(page, () => calls.execute(sql, paramsJson, mode === 'query')),
    }),
    thread: () => live.process.thread,
    kept: disk.look,
    isInTransaction: disk.isInTransaction,
    isTroubled: troubles.isAnyAhead,
    calmDown: troubles.calm,
    whenDone: (run) => {
      const { thread } = live.process;
      thread.later(run, callMs);
      thread.onEnd(run);
    },
    restart: () => {
      live.process.thread.end();
      calls.close();
      live.restarts += 1;
      live.process = start(live.restarts);
    },
    restarts: () => live.restarts,
    troubles,
  };
}
