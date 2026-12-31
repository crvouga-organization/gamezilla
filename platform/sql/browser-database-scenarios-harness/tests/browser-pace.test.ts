import { expect, test } from 'bun:test';
import { startThread } from '@platform/browser-model-harness/browser-thread';
import {
  connectPorts,
  createBroadcastChannels,
} from '@platform/browser-model-harness/messages';
import type { PaceName } from '@platform/browser-model-harness/pace';
import { PACES, rhythmOf } from '@platform/browser-model-harness/pace';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';

type Arrival = {
  readonly by: string;
  readonly letter: number;
  readonly tookMs: number;
};

const LETTERS = Array.from({ length: 40 }, (_, letter) => letter);

async function openModel(pace: PaceName) {
  const session = await virtualTimeRuntime().open(7);
  const problems: unknown[] = [];
  const host = {
    session,
    report: (error: unknown) => {
      problems.push(error);
    },
  };
  const { message } = rhythmOf(PACES[pace], session.ports.rng.fork('pace'));
  const terms = { onTheWay: (data: unknown) => [data], lasts: message };
  const { clock } = session.ports;
  const arrivals: Arrival[] = [];
  const hear =
    (by: string) =>
    ({ data }: { readonly data: unknown }) => {
      const letter = Number(data);
      arrivals.push({ by, letter, tookMs: clock.now() - startedAt - letter });
    };
  const startedAt = clock.now();
  const write = async (senders: readonly ((letter: number) => void)[]) => {
    for (const letter of LETTERS) {
      for (const send of senders) send(letter);
      await session.advanceTime(1);
    }
    await session.advanceTime(100);
    expect(problems).toEqual([]);
    return arrivals;
  };
  return {
    terms,
    hear,
    write,
    thread: (name: string) => startThread(host, name),
    [Symbol.asyncDispose]: () => session.dispose(),
  };
}

type Model = Awaited<ReturnType<typeof openModel>>;

function openPort({ terms, hear, thread }: Model, name: string) {
  const [outside, inside] = connectPorts(thread(name), thread('worker'), {
    announcesClosing: true,
    lasts: terms.lasts,
    toFirst: terms.onTheWay,
    toSecond: terms.onTheWay,
  });
  inside.onmessage = hear(name);
  inside.start();
  return (letter: number) => outside.postMessage(letter);
}

function openRadio({ terms, hear, thread }: Model, names: readonly string[]) {
  const channels = createBroadcastChannels(terms);
  const open = (name: string) => channels.constructorFor(thread(name))('radio');
  const listener = open('listener');
  listener.onmessage = hear('radio');
  return names.map((name) => {
    const channel = open(name);
    return (letter: number) => channel.postMessage(letter);
  });
}

const lettersOf = (arrivals: readonly Arrival[], name: string) =>
  arrivals.flatMap(({ by, letter }) => (by === name ? [letter] : []));

test('letters of one port arrive in the order they were sent, however long each takes', async () => {
  await using model = await openModel('uneven');
  const arrivals = await model.write([
    openPort(model, 'first page'),
    openPort(model, 'second page'),
  ]);
  expect(lettersOf(arrivals, 'first page')).toEqual(LETTERS);
  expect(lettersOf(arrivals, 'second page')).toEqual(LETTERS);
  const durations = new Set(arrivals.map(({ tookMs }) => tookMs));
  expect(durations.size).toBeGreaterThan(5);
});

test('letters of different ports overtake each other', async () => {
  await using model = await openModel('uneven');
  const arrivals = await model.write([
    openPort(model, 'first page'),
    openPort(model, 'second page'),
  ]);
  const place = (name: string, wanted: number) =>
    arrivals.findIndex(({ by, letter }) => by === name && letter === wanted);
  const isAhead = LETTERS.map(
    (letter) => place('first page', letter) < place('second page', letter)
  );
  expect(new Set(isAhead)).toEqual(new Set([true, false]));
});

test('one listener hears every sender of a radio in order', async () => {
  await using model = await openModel('uneven');
  const [first, second] = openRadio(model, ['first page', 'second page']);
  const arrivals = await model.write([
    (letter) => first?.(letter),
    (letter) => second?.(letter + 0.5),
  ]);
  const heard = arrivals.map(({ letter }) => letter);
  expect(heard.filter(Number.isInteger)).toEqual(LETTERS);
  expect(heard.filter((letter) => !Number.isInteger(letter))).toEqual(
    LETTERS.map((letter) => letter + 0.5)
  );
  expect(heard).not.toEqual(heard.toSorted((one, other) => one - other));
});

test('how long a letter takes does not depend on the letters of others', async () => {
  const took = async (names: readonly string[]) => {
    await using model = await openModel('uneven');
    const arrivals = await model.write(
      names.map((name) => openPort(model, name))
    );
    return arrivals.filter(({ by }) => by === 'first page');
  };
  expect(await took(['first page', 'second page'])).toEqual(
    await took(['first page'])
  );
});

test('at an even pace every letter takes the same time', async () => {
  await using model = await openModel('slow messages');
  const arrivals = await model.write([openPort(model, 'first page')]);
  expect(new Set(arrivals.map(({ tookMs }) => tookMs))).toEqual(
    new Set([PACES['slow messages'].messageMs])
  );
});
