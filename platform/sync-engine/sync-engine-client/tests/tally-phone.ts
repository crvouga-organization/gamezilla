import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  createMutationClient,
  type MutationClient,
} from '@platform/sync-engine-client/create-mutation-client';
import {
  MutationUploadQueue,
  type MutationUploadRow,
} from '@platform/sync-engine-client/mutation-upload-queue';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import { applied } from './mutation-upload-fixture';
import {
  addMark,
  addNote,
  addStroke,
  isMark,
  type Mark,
  openTallyDb,
  sendLetter,
} from './tally';

const CLIENT = 'client-1';

export type Sent = {
  readonly name: string;
  readonly id: string;
  readonly args: Mark;
  readonly createdAtMs: number;
};

function sentOf(row: MutationUploadRow): Sent {
  const args: unknown = JSON.parse(row.args);
  return {
    name: row.name,
    id: row.id,
    args: isMark(args) ? args : { id: '', after: '', marks: [] },
    createdAtMs: Date.parse(row.createdAt),
  };
}

type Connection = 'open' | 'broken' | 'silent';

function createOffice() {
  const requests: (readonly Sent[])[] = [];
  let connection: Connection = 'open';
  return {
    requests,
    setLine: (next: Connection) => {
      connection = next;
    },
    receive: async (rows: readonly MutationUploadRow[]): Promise<unknown> => {
      requests.push(rows.map(sentOf));
      if (connection === 'broken') throw new Error('The line broke');
      if (connection === 'silent') return new Promise(() => undefined);
      return applied(rows);
    },
  };
}

function countReads(store: SqlClient) {
  let reads = 0;
  const db: SqlClient = Object.assign(Object.create(store), {
    query: (query: Parameters<SqlClient['query']>[0]) => {
      reads += 1;
      return store.query(query);
    },
  });
  return { db, readsMade: () => reads };
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 60; turn += 1) await Promise.resolve();
}

function createIds() {
  let ids = 0;
  return () => {
    ids += 1;
    return `00000000-0000-4000-8000-${ids.toString(16).padStart(12, '0')}`;
  };
}

type MarkOptions = { readonly after?: string; readonly isStroke?: boolean };

function createWriter(phone: MutationClient, createId: () => string) {
  let last = 'start';
  const made = async (
    change: ReturnType<MutationClient['mutate']>
  ): Promise<string> => {
    const result = await change;
    if (!result.ok) throw new Error('The change was refused');
    await settle();
    return result.mutationId;
  };
  return {
    mark(
      points: number,
      { after = last, isStroke = false }: MarkOptions = {}
    ): Promise<string> {
      const id = createId();
      last = id;
      const step = { id, after, marks: [points] };
      return made(phone.mutate(isStroke ? addStroke : addMark, step));
    },
    note: () => made(phone.mutate(addNote, { id: createId() })),
    letter: () => made(phone.mutate(sendLetter, { id: createId() })),
  };
}

function createPhoneApp(store: SqlClient) {
  const { clock, timers } = createHarnessClock({ startMs: 1_000_000 });
  const { lifecycle, setForeground, setOnline } = createControllableLifecycle();
  const { receive, ...office } = createOffice();
  const { db, readsMade } = countReads(store);
  const errors: unknown[] = [];
  const makeQueue = () =>
    new MutationUploadQueue({
      db,
      bus: createTableChangeBus(),
      clientId: () => CLIENT,
      postBatch: receive,
      onError: (error) => errors.push(error),
      lifecycle,
      timers,
      now: clock.now,
    });
  return {
    ...office,
    clock,
    setForeground,
    setOnline,
    readsMade,
    errors,
    makeQueue,
  };
}

export async function openTallyPhone() {
  const store = await openTallyDb();
  const { clock, setForeground, setOnline, makeQueue, ...app } =
    createPhoneApp(store);
  const createId = createIds();
  let queue = makeQueue();
  const phone = createMutationClient({
    db: store,
    env: {
      actorId: 'alice',
      accountId: 'alice',
      deviceId: CLIENT,
      isAnon: false,
      now: () => new Date(clock.now()),
      createId,
    },
    ids: { clientId: CLIENT },
    connectivity: { isOnline: () => true },
    onQueued: () => queue.wake(),
    createId,
  });
  const { mark, note, letter } = createWriter(phone, createId);
  queue.start();
  await settle();
  return {
    ...app,
    mark,
    note,
    letter,
    db: store,
    nowMs: clock.now,
    async pass(ms: number, stepMs = 500): Promise<void> {
      const steps = Math.ceil(ms / stepMs);
      for (let step = 0; step < steps; step += 1) {
        clock.advance(Math.min(stepMs, ms - step * stepMs));
        await settle();
      }
    },
    async show(isShown: boolean): Promise<void> {
      setForeground(isShown);
      await settle();
    },
    async connect(isOnline: boolean): Promise<void> {
      setOnline(isOnline);
      await settle();
    },
    async restart(): Promise<void> {
      await queue.stop();
      queue = makeQueue();
      queue.start();
      await settle();
    },
    async close(): Promise<void> {
      await queue.stop();
      await store.disconnect();
    },
  };
}

export type TallyPhone = Awaited<ReturnType<typeof openTallyPhone>>;
