import { expect, test } from 'bun:test';
import {
  type ActorDefinition,
  actorEntry,
  installActorHost,
  openActor,
} from '../src/actor';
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
