import { expect, test } from 'bun:test';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createInMemoryPubSub } from '@platform/pubsub-shared/in-memory';
import type { PubSub } from '@platform/pubsub-shared/interface';
import {
  doorbellTopic,
  doorbellUrl,
} from '@product/app-module-shared/doorbell';
import { createDoorbells } from '@product/app-root-client/doorbells';

const DOOR = 'space:room-1';

const openPubSub = () => createInMemoryPubSub({ logger: createNoopLogger() });

function openHouse() {
  const lines: { readonly url: string; readonly line: PubSub }[] = [];
  const sent: { readonly url: string; readonly method: string | undefined }[] =
    [];
  const doorbells = createDoorbells({
    connect: (url) => {
      const line = openPubSub();
      lines.push({ url, line });
      return line;
    },
    send: async (url, { method }) => {
      sent.push({ url, method });
    },
  });
  return {
    doorbells,
    lines,
    sent,
    ringAt: (door: string) =>
      Promise.all(
        lines
          .filter(({ line }) => line.status() !== 'down')
          .map(({ line }) => line.publish(doorbellTopic(door), { rung: true }))
      ),
  };
}

test('several listeners at one door share one line', async () => {
  const { doorbells, lines, ringAt } = openHouse();
  const heard: string[] = [];
  const stopFirst = doorbells.listen(DOOR, () => heard.push('first'));
  const stopSecond = doorbells.listen(DOOR, () => heard.push('second'));

  await ringAt(DOOR);
  stopFirst();
  stopFirst();
  await ringAt(DOOR);

  expect(lines.map(({ url }) => url)).toEqual([doorbellUrl(DOOR)]);
  expect(heard).toEqual(['first', 'second', 'second']);
  expect(lines[0]?.line.status()).not.toBe('down');

  stopSecond();
  expect(lines[0]?.line.status()).toBe('down');
});

test('listening again after everyone left opens a new line', async () => {
  const { doorbells, lines, ringAt } = openHouse();
  doorbells.listen(DOOR, () => undefined)();
  let heard = 0;
  doorbells.listen(DOOR, () => {
    heard += 1;
  });

  await ringAt(DOOR);

  expect(lines).toHaveLength(2);
  expect(heard).toBe(1);
});

test('doors do not hear each other', async () => {
  const { doorbells, lines, ringAt } = openHouse();
  const heard: string[] = [];
  doorbells.listen(DOOR, () => heard.push('one'));
  doorbells.listen('space:room-2', () => heard.push('two'));

  await ringAt('space:room-2');

  expect(lines).toHaveLength(2);
  expect(heard).toEqual(['two']);
});

test('ringing sends one small request and opens no line', async () => {
  const { doorbells, lines, sent } = openHouse();

  await doorbells.ring(DOOR);

  expect(sent).toEqual([{ url: doorbellUrl(DOOR), method: 'POST' }]);
  expect(lines).toEqual([]);
});

test('a device without live updates listens to nothing', () => {
  const doorbells = createDoorbells({
    connect: () => null,
    send: async () => undefined,
  });
  expect(() => doorbells.listen(DOOR, () => undefined)()).not.toThrow();
});
