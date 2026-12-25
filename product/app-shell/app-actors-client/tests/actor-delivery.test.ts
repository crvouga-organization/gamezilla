import { expect, test } from 'bun:test';
import type { ActorPort } from '@platform/actor-shared/actor';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { actorDelivery } from '../src/actor-delivery';

function fixture() {
  const { clock, timers } = createHarnessClock();
  const pressure: boolean[] = [];
  const updates: unknown[] = [];
  const callbacks = new Set<(at: number) => void>();
  const delivery = actorDelivery({
    clock,
    timers,
    frame: {
      request(draw) {
        callbacks.add(draw);
        return 1;
      },
      cancel: () => callbacks.clear(),
    },
    background: new Set(['review']),
    setPressure: (value) => pressure.push(value),
  });
  function connect(name: string, cost = 0) {
    let next: (value: unknown) => void = () => {};
    const port: ActorPort = {
      listen(receive) {
        next = receive;
      },
      post() {},
      close() {},
    };
    const actor = delivery.pace(() => port)(name);
    actor?.listen(
      (value) => {
        updates.push(value);
        clock.advance(cost);
      },
      (error) => {
        throw error;
      }
    );
    return {
      send: (value: unknown) => next(value),
      stop: () => actor?.close(),
    };
  }
  function paint(at: number) {
    const pending = [...callbacks];
    callbacks.clear();
    for (const draw of pending) draw(at);
  }
  return { delivery, updates, callbacks, clock, pressure, connect, paint };
}

test('analysis bursts yield at the time budget without blocking gameplay, room commits or sync', () => {
  const { connect, paint, updates, delivery } = fixture();
  const review = connect('review', 0.5);
  for (let i = 0; i < 6; i++) review.send(i);
  connect('pong-simulation').send('input');
  connect('match-room').send('ack');
  connect('sync-wire').send('merge');
  expect(updates).toEqual([0, 1, 'input', 'ack', 'merge']);
  expect(delivery.inspect().pending).toBe(4);
  paint(16);
  expect(updates.slice(-2)).toEqual([2, 3]);
  paint(32);
  expect(updates.slice(-2)).toEqual([4, 5]);
  expect(delivery.inspect()).toMatchObject({
    pending: 0,
    deferred: 4,
    peak: 4,
  });
  delivery.dispose();
});

test('a closed mailbox drops its deferred events and suspended frames cannot strand jobs', () => {
  const { connect, clock, updates, delivery, callbacks } = fixture();
  const first = connect('review', 1);
  const second = connect('review', 1);
  first.send('first');
  first.send('stale');
  second.send('second');
  first.stop();
  clock.advance(81);
  expect(updates).toEqual(['first', 'second']);
  second.send('late');
  delivery.dispose();
  clock.advance(100);
  expect(updates).toHaveLength(2);
  expect(callbacks.size).toBe(0);
  expect(clock.pendingOneShotCount()).toBe(0);
});

test('zero cost callbacks still obey the count cap and FIFO while a burst drains', () => {
  const { connect, paint, updates, delivery } = fixture();
  const review = connect('review');
  const messages = Array.from({ length: 120 }, (_, index) => index);
  for (const message of messages) review.send(message);
  expect(updates).toHaveLength(24);
  for (let i = 1; i <= 4; i++) paint(i * 8);
  expect(updates).toEqual(messages);
  delivery.dispose();
});

test('a missed 120Hz cadence constrains background work and recovers after smooth frames', () => {
  const { connect, paint, pressure, callbacks, delivery } = fixture();
  const review = connect('review');
  for (const at of [0, 8, 16, 24, 32, 40, 48, 65, 82]) paint(at);
  expect(pressure).toEqual([true]);
  review.send(1);
  for (let i = 1; i <= 26; i++) paint(82 + i * 8);
  expect(pressure).toEqual([true, false]);
  expect(callbacks.size).toBe(0);
  delivery.dispose();
});
