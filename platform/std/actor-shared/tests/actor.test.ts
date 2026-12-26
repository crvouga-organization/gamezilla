import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  type ActorContext,
  type ActorDefinition,
  actorEntry,
  installActorHost,
  openActor,
  openRemoteActor,
} from '../src/actor';
import { controlledActorHost } from '../src/actor-harness';
import { actorPool } from '../src/actor-pool';
import { localPorts } from '../src/actor-protocol';

const number = (v: unknown): v is number => typeof v === 'number';
const counter: ActorDefinition<number, number, number> = {
  name: 'counter-v1',
  input: number,
  output: number,
  event: number,
  create: () => {
    let count = 0;
    return async (value, { emit }) => {
      const last = count;
      await Promise.resolve();
      count = last + value;
      emit(count);
      return count;
    };
  },
};

test('serializes asynchronous state changes, preserves instance isolation and unsubscribes', async () => {
  const ref = openActor(counter);
  const other = openActor(counter);
  const events: number[] = [];
  const off = ref.subscribe((n) => events.push(n));
  const first = ref.ask(1);
  const second = ref.ask(2);
  expect(events).toEqual([]);
  expect(await Promise.all([first, second])).toEqual([1, 3]);
  off();
  expect(await ref.ask(3)).toBe(6);
  expect(events).toEqual([1, 3]);
  expect(await other.ask(2)).toBe(2);
  ref.stop();
  other.stop();
});

test('stopping a running request aborts the handler context and suppresses new events', async () => {
  const started = Promise.withResolvers<ActorContext<number>>();
  const finished = Promise.withResolvers<number>();
  const ref = openActor({
    ...counter,
    create: () => (_, context) => {
      started.resolve(context);
      return finished.promise;
    },
  });
  const events: number[] = [];
  ref.subscribe((value) => events.push(value));
  const request = ref.ask(1);
  const context = await started.promise;
  const aborted = Promise.withResolvers<void>();
  context.signal.addEventListener('abort', () => aborted.resolve());
  ref.stop();
  await expect(request).rejects.toThrow();
  await aborted.promise;
  context.emit(1);
  finished.resolve(1);
  await Promise.resolve();
  expect(events).toEqual([]);
});

test('aborts queued work without mutating state and enforces capacity', async () => {
  const ref = openActor(counter, { capacity: 2 });
  const abort = new AbortController();
  const first = ref.ask(1);
  const queued = ref.ask(5, { signal: abort.signal });
  abort.abort();
  await expect(ref.ask(3)).rejects.toThrow('mailbox full');
  await expect(queued).rejects.toThrow();
  expect(await first).toBe(1);
  expect(await ref.ask(1)).toBe(2);
  ref.stop();
});

test('a registered port handles requests and shutdown rejects outstanding work', async () => {
  const remove = installActorHost(() => {
    const [client, server] = localPorts();
    actorEntry(counter)(server);
    return client;
  });
  try {
    const ref = openActor(counter);
    expect(ref.remote).toBe(true);
    expect(await ref.ask(4)).toBe(4);
    const job = ref.ask(1);
    ref.stop();
    await expect(job).rejects.toThrow('stopped');
    expect(ref.pending()).toBe(0);
    await expect(ref.ask(1)).rejects.toThrow('stopped');
  } finally {
    remove();
  }
});

test('invalid input rejects one request and leaves the mailbox usable', async () => {
  const ref = openActor({
    ...counter,
    input: (value: unknown): value is number => number(value) && value >= 0,
  });
  await expect(ref.ask(-1)).rejects.toThrow('Invalid actor input');
  expect(await ref.ask(3)).toBe(3);
  ref.stop();
});

test('bounded leases cancel while queued, discard unhealthy hosts and retire idle ones', async () => {
  const { timers, clock } = createHarnessClock();
  const retired: number[] = [];
  let created = 0;
  const pool = actorPool({
    open: () => ({ id: ++created }),
    close: (item) => {
      retired.push(item.id);
    },
    limit: 1,
    backlog: 1,
    timers,
    idleMs: 100,
  });
  const signal = new AbortController().signal;
  const a = await pool.acquire(signal);
  const abort = new AbortController();
  const queued = pool.acquire(abort.signal);
  await expect(pool.acquire(signal)).rejects.toThrow('full');
  abort.abort();
  await expect(queued).rejects.toThrow('Cancelled');
  const next = pool.acquire(signal);
  a.release(true);
  const b = await next;
  expect(b.resource).toBe(a.resource);
  a.release(false);
  b.release(false);
  const c = await pool.acquire(signal);
  expect(c.resource.id).toBe(2);
  c.release(true);
  clock.advance(100);
  expect(retired).toEqual([1, 2]);
  expect(pool.stats()).toEqual({ live: 0, idle: 0, waiting: 0 });
  pool.dispose();
  await expect(pool.acquire(signal)).rejects.toThrow('disposed');
});

test('the virtual clock controls both hops and isolates late frames from a replacement', async () => {
  const { timers, clock } = createHarnessClock();
  const host = controlledActorHost(
    new Map([[counter.name, actorEntry(counter)]]),
    timers,
    10
  );
  const old = openActor(counter, { host });
  const stale = old.ask(44);
  old.stop();
  await expect(stale).rejects.toThrow('stopped');
  const ref = openActor(counter, { host });
  const result = ref.ask(9);
  clock.advance(10);
  for (let step = 0; step < 10; step++) {
    if (clock.pendingOneShotCount() === 2) break;
    await Promise.resolve();
  }
  expect(clock.pendingOneShotCount()).toBe(2);
  expect(ref.pending()).toBe(1);
  clock.advance(10);
  expect(await result).toBe(9);
  ref.stop();
});

test('an incompatible host cannot acknowledge requests', async () => {
  const [client, server] = localPorts();
  const ref = openActor(counter, { host: () => client });
  const result = ref.ask(2);
  server.post({ kind: 'ready', id: 999, data: counter.name });
  await expect(result).rejects.toThrow('Unexpected actor reply');
  expect(ref.pending()).toBe(0);
});

test('actors can hand off output ownership while leaving input intact', async () => {
  const bytes = new Uint8Array([9, 4]);
  const ref = openActor({
    name: 'transfer',
    input: number,
    output: (value): value is Uint8Array => value instanceof Uint8Array,
    create: () => () => bytes,
    transferOutput: (output) => [output.buffer],
  });
  try {
    expect(await ref.ask(1)).toEqual(new Uint8Array([9, 4]));
    expect(bytes.byteLength).toBe(0);
  } finally {
    ref.stop();
  }
});

test('scheduled publications have one credit independent of requests and stop with the actor', async () => {
  const { clock, timers } = createHarnessClock();
  const offered: boolean[] = [];
  const received: number[] = [];
  const ticker: ActorDefinition<number, number, number> = {
    ...counter,
    create(runtime) {
      if (!runtime) throw new Error('missing clock');
      const handle = runtime.timers.setInterval(() => {
        offered.push(runtime.publish(runtime.clock.now()));
      }, 10);
      runtime.signal.addEventListener('abort', () =>
        runtime.timers.clearInterval(handle)
      );
      return (value) => value;
    },
  };
  const [client, server] = localPorts();
  actorEntry(ticker)(server, clock, timers);
  const ref = openActor(ticker, { host: () => client });
  ref.subscribe((value) => received.push(value));
  await ref.ask(1);
  clock.advance(10);
  clock.advance(10);
  expect(offered).toEqual([true, false]);
  await ref.ask(2);
  clock.advance(10);
  await ref.ask(3);
  expect(received).toEqual([10, 30]);
  ref.stop();
  clock.advance(10);
  expect(offered).toEqual([true, false, true]);
});

test('remote-only contracts never instantiate a local handler', async () => {
  const { name, input, output } = counter;
  const contract = { name, input, output, event: number };
  expect(openRemoteActor(contract)).toBeNull();
  const restore = installActorHost(() => {
    const [caller, worker] = localPorts();
    actorEntry(counter)(worker);
    return caller;
  });
  try {
    const ref = openRemoteActor(contract);
    expect(await ref?.ask(3)).toBe(3);
    ref?.stop();
  } finally {
    restore();
  }
});

test('warm modules use spare capacity, and pressure drains leases without interrupting active work', async () => {
  const { timers } = createHarnessClock();
  const closed: number[] = [];
  let next = 0;
  const pool = actorPool({
    timers,
    limit: 2,
    backlog: 2,
    idleMs: 100,
    open: () => ({ id: ++next }),
    close: (slot) => closed.push(slot.id),
  });
  const warm: number[] = [];
  pool.warm((slot) => warm.push(slot.id));
  const signal = new AbortController().signal;
  const a = await pool.acquire(signal);
  expect(warm).toEqual([a.resource.id]);
  const b = await pool.acquire(signal);
  pool.setPressure(true);
  pool.warm((slot) => warm.push(slot.id));
  expect(warm).toEqual([1]);
  const queued = pool.acquire(signal);
  expect(closed).toEqual([]);
  a.release(true);
  expect(closed).toEqual([1]);
  expect(pool.stats().waiting).toBe(1);
  pool.setPressure(false);
  const c = await queued;
  expect(c.resource.id).toBe(3);
  b.release(true);
  c.release(true);
  pool.setPressure(true);
  expect(pool.stats().idle).toBe(1);
  pool.dispose();
  expect(closed).toHaveLength(3);
});

test('only sustained pressure retires the final idle worker and never an active lease', async () => {
  const { clock, timers } = createHarnessClock();
  const closed: number[] = [];
  let next = 0;
  const pool = actorPool({
    timers,
    limit: 2,
    backlog: 2,
    idleMs: 15000,
    pressureIdleMs: 2000,
    open: () => ({ id: ++next }),
    close: (slot) => closed.push(slot.id),
  });
  const signal = new AbortController().signal;
  const first = await pool.acquire(signal);
  first.release(true);
  pool.setPressure(true);
  clock.advance(1999);
  pool.setPressure(false);
  clock.advance(2001);
  expect(closed).toEqual([]);
  pool.setPressure(true);
  clock.advance(1000);
  const held = await pool.acquire(signal);
  clock.advance(3000);
  expect(closed).toEqual([]);
  held.release(true);
  clock.advance(2000);
  expect(closed).toEqual([1]);
  expect(pool.stats().idle).toBe(0);
  const fresh = await pool.acquire(signal);
  expect(fresh.resource.id).toBe(2);
  fresh.release(true);
  pool.dispose();
  expect(clock.pendingOneShotCount()).toBe(0);
});
