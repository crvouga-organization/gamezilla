import { expect, test } from 'bun:test';
import { installActorHost } from '@platform/actor-shared/actor';
import { envelope, localPorts } from '@platform/actor-shared/actor-protocol';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createAppModeration } from '@product/moderation-shared/policy';
import { markWritten } from '@product/moderation-shared/user-written';
import { rankProfiles } from '../src/profile-order';
import { loadProfileRanking } from '../src/profile-ranking';
import entry from '../src/profile-ranking.actor';

const rows = Array.from({ length: 200 }, (_, i) => ({
  id: 'user-' + i,
  username: markWritten('username', 'player_' + i),
  avatar_config: 'portrait-' + i,
}));
const policy = createAppModeration([
  { kind: 'username', name: 'player_10', sinceMs: 1 },
]);

function host() {
  const queue: (() => void)[] = [];
  const sent: unknown[] = [];
  let closed = 0;
  let fail = () => {};
  const remove = installActorHost((name) => {
    if (name !== 'profile-ranking') return null;
    const [local, worker] = localPorts((fn) => queue.push(fn));
    entry(worker);
    fail = worker.close;
    return {
      ...local,
      post(value, transfer) {
        const frame = envelope(value);
        if (frame?.kind === 'ask') sent.push(frame.data);
        local.post(value, transfer);
      },
      close() {
        closed++;
        local.close();
      },
    };
  });
  async function drain() {
    for (let i = 0; i < 32; i++) {
      for (const send of queue.splice(0)) send();
      await Promise.resolve();
    }
  }
  return { sent, closed: () => closed, drain, remove, fail: () => fail() };
}

test('search jobs preserve moderation and tie breaks, cancel stale queries and never copy portraits', async () => {
  const worker = host();
  const answers: unknown[] = [];
  const delivery = {
    timers: undefined,
    now: undefined,
    done: (result: unknown) => answers.push(result),
  };
  const base = { rows, policy, limit: 20 };
  try {
    loadProfileRanking({ ...base, query: '' }, delivery);
    await worker.drain();
    expect(answers).toEqual([rankProfiles(rows, '', policy)]);
    expect(JSON.stringify(worker.sent)).not.toContain('portrait-');
    const cancel = loadProfileRanking({ ...base, query: 'player_1' }, delivery);
    cancel?.();
    loadProfileRanking({ ...base, query: 'player_10' }, delivery);
    await worker.drain();
    expect(answers).toEqual([
      rankProfiles(rows, '', policy),
      rankProfiles(rows, 'player_10', policy, 20),
    ]);
    expect(worker.sent.length).toBe(3);
    expect(worker.closed()).toBe(3);
  } finally {
    worker.remove();
  }
});

test('worker failure falls back in batches and leaving cancels the next batch', async () => {
  const worker = host();
  const { clock, timers } = createHarnessClock();
  const job = { rows, query: 'player', policy, limit: undefined };
  const answers: unknown[] = [];
  const delivery = {
    timers,
    now: clock.now,
    done: (result: unknown) => answers.push(result),
  };
  try {
    loadProfileRanking(job, delivery);
    worker.fail();
    await worker.drain();
    clock.advance(1);
    expect(answers).toEqual([]);
    for (let i = 0; i < 8; i++) clock.advance(1);
    expect(answers).toEqual([rankProfiles(rows, 'player', policy)]);
    expect(clock.nextDueAt()).toBeNull();
  } finally {
    worker.remove();
  }
  const cancel = loadProfileRanking(job, delivery);
  clock.advance(1);
  cancel?.();
  expect(clock.nextDueAt()).toBeNull();
  expect(answers).toHaveLength(1);
});

test('a custom moderator cannot use a different policy in the worker', () => {
  const worker = host();
  try {
    const answers: unknown[] = [];
    const custom = { ...policy };
    loadProfileRanking(
      { rows, query: '', policy: custom, limit: undefined },
      {
        timers: undefined,
        now: undefined,
        done: (result) => answers.push(result),
      }
    );
    expect(answers).toEqual([rankProfiles(rows, '', custom)]);
    expect(worker.sent).toEqual([]);
  } finally {
    worker.remove();
  }
});
