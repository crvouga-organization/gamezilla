import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { createSqliteWorkerSlot } from '@platform/sql-client-sqlite-web-client/spawn-sqlite-worker';
import type { SqliteWorkerPort } from '@platform/sql-client-sqlite-web-shared/protocol';
import {
  isSqliteWorkerRequest,
  isSqliteWorkerResponse,
  sqliteWorkerRequest,
} from '@platform/sql-client-sqlite-web-shared/protocol';
import { createSqliteWorkerRpc } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-client';
import {
  attachSqliteWorkerHost,
  createSqliteWorkerHost,
} from '@platform/sql-client-sqlite-web-shared/sqlite-worker-host';
import type { SqliteWorkerHandle } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-sql-owner';

type FakeWorker = SqliteWorkerHandle & {
  readonly name: string;
  readonly asked: unknown[];
  terminated: boolean;
};

function fakeStarts() {
  const started: FakeWorker[] = [];
  const start = (name: string): FakeWorker => {
    const worker: FakeWorker = {
      name,
      asked: [],
      terminated: false,
      onmessage: null,
      onerror: null,
      postMessage: (message) => {
        worker.asked.push(message);
      },
      terminate: () => {
        worker.terminated = true;
      },
    };
    started.push(worker);
    return worker;
  };
  return { started, start };
}

function startedAt(started: readonly FakeWorker[], index: number): FakeWorker {
  return present(started[index], `started worker ${index}`);
}

function fail(worker: FakeWorker): void {
  worker.onerror?.(new ErrorEvent('error', { message: 'Unexpected token <' }));
}

describe('sqlite worker slot warming', () => {
  test('the first open adopts the warm worker instead of starting another', () => {
    const { started, start } = fakeStarts();
    const slot = createSqliteWorkerSlot(start);
    slot.warm();
    const adopted = slot.spawn('user_1');
    expect(started).toHaveLength(1);
    expect(adopted).toBe(startedAt(started, 0));
    expect(adopted.onerror).toBeNull();
    expect(startedAt(started, 0).terminated).toBe(false);
  });

  test('later opens start their own worker, and the page warms only once', () => {
    const { started, start } = fakeStarts();
    const slot = createSqliteWorkerSlot(start);
    slot.warm();
    slot.spawn('user_1');
    slot.warm();
    const second = slot.spawn('user_1');
    expect(started).toHaveLength(2);
    expect(second).toBe(startedAt(started, 1));
    expect(startedAt(started, 1).name).toBe('sqlite:user_1');
  });

  test('a warm worker whose script failed is replaced, so the open sees its own error', () => {
    const { started, start } = fakeStarts();
    const slot = createSqliteWorkerSlot(start);
    slot.warm();
    fail(startedAt(started, 0));
    const opened = slot.spawn('user_1');
    expect(started).toHaveLength(2);
    expect(startedAt(started, 0).terminated).toBe(true);
    expect(opened).toBe(startedAt(started, 1));
  });
});

describe('sqlite worker slot program', () => {
  // regression: returning-launch-fetched-its-program-after-the-database-opened
  test('a returning launch asks the warm worker for its program before anything opens', () => {
    const { started, start } = fakeStarts();
    const slot = createSqliteWorkerSlot(start);
    slot.warm('program-a.js');
    const { asked } = startedAt(started, 0);
    expect(asked).toEqual([
      expect.objectContaining({
        op: 'prepareProgram',
        args: {
          module: 'program-a.js',
          input: { kind: 'prepare', target: 'base' },
        },
      }),
    ]);
    expect(slot.spawn('user_1')).toBe(startedAt(started, 0));
    expect(asked).toHaveLength(1);
  });

  test('a first visit downloads no program early', () => {
    const { started, start } = fakeStarts();
    createSqliteWorkerSlot(start).warm();
    expect(startedAt(started, 0).asked).toEqual([]);
  });
});

function hostWithSlowProgram() {
  const opened: string[] = [];
  const answers: string[] = [];
  const answered = Promise.withResolvers<void>();
  const port: SqliteWorkerPort = {
    onmessage: null,
    postMessage: (message) => {
      if (isSqliteWorkerResponse(message)) answers.push(message.id);
      if (answers.includes('open_1')) answered.resolve();
    },
  };
  attachSqliteWorkerHost(
    port,
    createSqliteWorkerHost(
      {
        open: (dbName) => {
          opened.push(dbName);
          return Promise.reject(new Error('not needed here'));
        },
        wipe: () => Promise.resolve(),
      },
      undefined,
      undefined,
      () => new Promise(() => undefined)
    )
  );
  return {
    opened,
    answers,
    answered: answered.promise,
    hear: (data: unknown) =>
      port.onmessage?.(new MessageEvent('message', { data })),
  };
}

describe('sqlite worker program asked for early', () => {
  test('opens no database, and a later open does not wait for it', async () => {
    const { started, start } = fakeStarts();
    createSqliteWorkerSlot(start).warm('program-a.js');
    const { opened, answers, answered, hear } = hostWithSlowProgram();
    for (const message of startedAt(started, 0).asked) hear(message);
    expect(opened).toEqual([]);
    hear(sqliteWorkerRequest('open_1', 'open', { dbName: 'app' }));
    await answered;
    expect(opened).toEqual(['app']);
    expect(answers).toEqual(['open_1']);
  });

  test('its late answer is never taken for the answer to the open', async () => {
    const { started, start } = fakeStarts();
    const slot = createSqliteWorkerSlot(start);
    slot.warm('program-a.js');
    const worker = startedAt(started, 0);
    const [early] = worker.asked;
    if (!isSqliteWorkerRequest(early)) throw new Error('no early request');
    const rpc = createSqliteWorkerRpc(slot.spawn('user_1'));
    let isOpen = false;
    const opening = rpc.request('open', { dbName: 'user_1' }).then(() => {
      isOpen = true;
    });
    const answer = (id: string) =>
      worker.onmessage?.(
        new MessageEvent('message', { data: { id, ok: true, result: null } })
      );
    answer(early.id);
    await Promise.resolve();
    expect(isOpen).toBe(false);
    const open = worker.asked.at(-1);
    if (!isSqliteWorkerRequest(open)) throw new Error('no open request');
    answer(open.id);
    await opening;
    expect(isOpen).toBe(true);
  });
});

describe('sqlite worker slot release', () => {
  test('discard frees an unclaimed warm worker and leaves a claimed one alone', () => {
    const unclaimed = fakeStarts();
    const idle = createSqliteWorkerSlot(unclaimed.start);
    idle.warm();
    idle.discard();
    expect(startedAt(unclaimed.started, 0).terminated).toBe(true);

    const claimed = fakeStarts();
    const used = createSqliteWorkerSlot(claimed.start);
    used.warm();
    used.spawn('user_1');
    used.discard();
    expect(startedAt(claimed.started, 0).terminated).toBe(false);
  });

  test('without warming, opens start a worker as before', () => {
    const { started, start } = fakeStarts();
    const slot = createSqliteWorkerSlot(start);
    slot.discard();
    const opened = slot.spawn('user_1');
    expect(started).toHaveLength(1);
    expect(opened).toBe(startedAt(started, 0));
    expect(startedAt(started, 0).name).toBe('sqlite:user_1');
  });

  test('a worker that cannot start leaves the open to report it', () => {
    let calls = 0;
    const slot = createSqliteWorkerSlot(() => {
      calls += 1;
      throw new Error('Workers are blocked');
    });
    expect(() => slot.warm()).not.toThrow();
    expect(() => slot.spawn('user_1')).toThrow('Workers are blocked');
    expect(calls).toBe(2);
  });
});
