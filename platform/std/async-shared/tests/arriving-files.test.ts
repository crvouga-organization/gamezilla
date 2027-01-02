import { expect, test } from 'bun:test';
import { createFileArrivals } from '@platform/async-shared/arriving-files';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';

type Answer = (signal: AbortSignal | null | undefined) => Promise<Response>;

const here: Answer = async () => new Response('export const part = 1;');
const gone: Answer = async () => new Response('', { status: 404 });
const overloaded: Answer = async () => new Response('', { status: 503 });
const refusedForNow: Answer = async () => new Response('', { status: 429 });
const lost: Answer = () => Promise.reject(new TypeError('Failed to fetch'));

async function settle(): Promise<void> {
  for (let turn = 0; turn < 12; turn += 1) await Promise.resolve();
}

function network(
  answers: Readonly<Record<string, readonly Answer[]>>,
  downloaded: readonly string[] = []
) {
  const { clock, timers } = createHarnessClock();
  const started = clock.now();
  const asked: Record<string, number[]> = {};
  const prepared: string[] = [];
  const arrives = createFileArrivals({
    timers,
    monotonicNow: clock.now,
    isHere: (url) => downloaded.includes(url),
    prepare: (url) => prepared.push(url),
    request: (url, { signal }) => {
      const times = asked[url] ?? [];
      const known = answers[url] ?? [];
      const answer = known[Math.min(times.length, known.length - 1)] ?? here;
      asked[url] = [...times, clock.now() - started];
      return answer(signal);
    },
  });
  const pass = async (ms: number): Promise<void> => {
    clock.advance(ms);
    await settle();
  };
  return { arrives, asked, pass, prepared };
}

async function hasArrived(arrival: Promise<void>): Promise<boolean> {
  let arrived = false;
  void arrival.then(() => {
    arrived = true;
  });
  await settle();
  return arrived;
}

test('a file is asked for once, however many parts need it, and is handed on when it is here', async () => {
  const { arrives, asked, prepared } = network({});
  const both = Promise.all([arrives('/a.js'), arrives('/a.js')]);
  expect(prepared).toEqual([]);
  await both;
  await arrives('/a.js');
  expect(asked).toEqual({ '/a.js': [0] });
  expect(prepared).toEqual(['/a.js']);
});

test('a file that the page has already is not asked for', async () => {
  const { arrives, asked } = network({}, ['/a.js']);
  await arrives('/a.js');
  expect(asked).toEqual({});
});

// regression: one-lost-file-closed-a-screen-for-good
test('a file that is lost on its way is asked for again until it arrives', async () => {
  const { arrives, asked, pass } = network({
    '/a.js': [lost, overloaded, refusedForNow, here],
  });
  const arrival = arrives('/a.js');
  expect(await hasArrived(arrival)).toBe(false);
  await pass(500);
  await pass(1_000);
  expect(await hasArrived(arrival)).toBe(false);
  await pass(2_000);
  expect(await hasArrived(arrival)).toBe(true);
  expect(asked).toEqual({ '/a.js': [0, 500, 1_500, 3_500] });
});

test('during a long outage a file is asked for every eight seconds', async () => {
  const { arrives, asked, pass } = network({ '/b.js': [lost] });
  await arrives('/a.js');
  const arrival = arrives('/b.js');
  await settle();
  for (let second = 0; second < 40; second += 1) await pass(1_000);
  expect(await hasArrived(arrival)).toBe(false);
  expect(asked['/b.js']).toEqual([
    0, 1_000, 2_000, 4_000, 8_000, 16_000, 24_000, 32_000, 40_000,
  ]);
});

test('where no file can be fetched at all, the browser loads them itself', async () => {
  const { arrives, asked, pass, prepared } = network({ '/a.js': [lost] });
  const arrival = arrives('/a.js');
  await settle();
  await pass(500);
  expect(await hasArrived(arrival)).toBe(false);
  await pass(1_000);
  expect(await hasArrived(arrival)).toBe(true);
  expect(prepared).toEqual([]);
  expect(asked).toEqual({ '/a.js': [0, 500, 1_500] });
});

test('a file the server no longer has is left to the browser, and asked for when it is needed again', async () => {
  const { arrives, asked, prepared } = network({ '/a.js': [gone] });
  await arrives('/a.js');
  await arrives('/a.js');
  expect(asked).toEqual({ '/a.js': [0, 0] });
  expect(prepared).toEqual([]);
});

test('a request without an answer is given up and repeated', async () => {
  const unanswered: Answer = (signal) =>
    new Promise((_answer, refuse) => {
      signal?.addEventListener('abort', () => refuse(new Error('given up')));
    });
  const { arrives, asked, pass } = network({ '/a.js': [unanswered, here] });
  const arrival = arrives('/a.js');
  await pass(19_999);
  await pass(1);
  await pass(499);
  expect(asked).toEqual({ '/a.js': [0] });
  await pass(1);
  expect(await hasArrived(arrival)).toBe(true);
  expect(asked).toEqual({ '/a.js': [0, 20_500] });
});

test('a slow file is not given up once the server has answered', async () => {
  let given: AbortSignal | null | undefined;
  const slow: Answer = async (signal) => {
    given = signal;
    const body = new Promise<ArrayBuffer>(() => undefined);
    return Object.assign(new Response(''), { arrayBuffer: () => body });
  };
  const { arrives, asked, pass } = network({ '/a.js': [slow] });
  void arrives('/a.js');
  await settle();
  await pass(60_000);
  expect(given?.aborted).toBe(false);
  expect(asked).toEqual({ '/a.js': [0] });
});
