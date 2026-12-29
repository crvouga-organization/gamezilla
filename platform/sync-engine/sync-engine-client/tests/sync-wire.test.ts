import { expect, test } from 'bun:test';
import { installActorHost } from '@platform/actor-shared/actor';
import { envelope, localPorts } from '@platform/actor-shared/actor-protocol';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { MutationUploadQueue } from '@platform/sync-engine-client/mutation-upload-queue';
import { createSyncHttpClient } from '@platform/sync-engine-client/sync-http-client';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import { postQueryBatch } from '@platform/sync-engine-wire-client/post-query-batch';
import entry from '@platform/sync-engine-wire-client/sync-wire.actor';
import { queryChunks } from '@platform/sync-engine-wire-client/sync-wire-client';
import { applied, drain, queueWith } from './mutation-upload-fixture';

function wireClient(afterWrite: () => void) {
  const { clock, timers } = createHarnessClock({ startMs: 0 });
  const sent: unknown[] = [];
  const query = { name: 'notes', params: { text: '🌐' } };
  const replies = [
    Response.json({ reason: 'expired' }, { status: 401 }),
    Response.json({ responses: [{ status: 'not_modified' }] }),
    Response.json({ responses: [{ status: 'unknown' }] }),
  ];
  const client = createSyncHttpClient({
    getBaseUrl: () => 'https://sync.test',
    fetchFn: async (_, init) => {
      sent.push(init?.body);
      const reply = replies.shift();
      if (reply) return reply;
      afterWrite();
      return Response.json({
        ok: true,
        serverTimeMs: 10000,
        ackSeq: 2,
        verdicts: ['m-1', 'm-2'].map((mutationId) => ({
          mutationId,
          status: 'applied',
        })),
      });
    },
    auth: {
      getAccountId: () => 'a',
      getDeviceId: () => 'd',
      getSessionToken: () => 'old',
    },
    getFreshAuthToken: async () => 'new',
    now: clock.now,
    timers,
  });
  return { client, sent, query };
}

test('sync uses the wire actor and survives losing it after a write without reposting', async () => {
  const tasks: unknown[] = [];
  let loseReply = false;
  const uninstall = installActorHost((name) => {
    if (name !== 'sync-wire') return null;
    const [client, server] = localPorts();
    entry(server);
    return {
      ...client,
      post(raw) {
        const frame = envelope(raw);
        const task = frame?.data;
        if (task && typeof task === 'object' && 'kind' in task)
          tasks.push(task.kind);
        if (task && typeof task === 'object' && 'bytes' in task)
          expect(task.bytes).toBeInstanceOf(Blob);
        if (loseReply) server.close();
        else client.post(raw);
      },
    };
  });
  const db = await queueWith(['{"n":1}', '{"n":2}']);
  try {
    const { client, sent, query } = wireClient(() => {
      loseReply = true;
    });
    expect(await postQueryBatch(client.postQueries, [query])).toEqual([
      { status: 'not_modified' },
    ]);
    expect(sent).toEqual(Array(2).fill(JSON.stringify({ queries: [query] })));
    await expect(client.postQueries([query])).rejects.toThrow(
      'no known status'
    );
    const result = await drain(db, async (rows) => {
      const response = await client.postMutations(rows);
      expect(sent.at(-1)).toBe(JSON.stringify({ mutations: rows }));
      expect(response).toEqual(applied(rows));
      return response;
    });
    expect(result).toEqual({ errors: [], refused: [] });
    expect(sent).toHaveLength(4);
    expect(tasks.filter((kind) => kind === 'mutations')).toEqual(['mutations']);
    expect(
      tasks.filter((kind) => kind === 'queries').length
    ).toBeGreaterThanOrEqual(2);
    expect(tasks.at(-1)).toBe('mutations');
  } finally {
    uninstall();
    await db.disconnect();
    await queryChunks([{ name: 'notes', params: {} }]).catch(() => undefined);
  }
});

test('a reconnect during worker sizing cancels the stale batch and immediately resumes', async () => {
  const db = await queueWith(['{}']);
  const { clock, timers } = createHarnessClock({ startMs: 0 });
  const { lifecycle, setOnline } = createControllableLifecycle();
  const errors: unknown[] = [];
  const sent: string[] = [];
  const frames: string[] = [];
  const uninstall = installActorHost((name) => {
    if (name !== 'sync-wire') return null;
    const [client, server] = localPorts();
    entry(server);
    return {
      ...client,
      post(raw) {
        const frame = envelope(raw);
        if (!frame) return;
        frames.push(frame.kind);
        if (frames.length === 1) {
          client.post(raw);
          setOnline(false);
          setOnline(true);
        } else if (frame.kind === 'cancel') client.post(raw);
        else server.close();
      },
    };
  });
  const queue = new MutationUploadQueue({
    db,
    bus: createTableChangeBus(),
    clientId: () => 'client-1',
    postBatch: async (rows) => {
      sent.push(...rows.map((row) => row.id));
      return applied(rows);
    },
    onError: (error) => errors.push(error),
    lifecycle,
    timers,
    now: clock.now,
  });
  try {
    queue.start();
    for (let turn = 0; turn < 200; turn++) await Promise.resolve();
    expect(frames).toEqual(['ask', 'cancel', 'ask']);
    expect(errors).toEqual([]);
    expect(sent).toEqual(['m-1']);
  } finally {
    await queue.stop();
    uninstall();
    await db.disconnect();
  }
});
