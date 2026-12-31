import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createHarnessPage } from '@platform/clock-shared/simulated-page';

const FRAME_MS = 1000 / 60;

function openPage(startMs = 0) {
  const { clock, timers } = createHarnessClock({ startMs });
  const page = createHarnessPage({ clock, timers });
  const wait = (ms: number): void => {
    const end = clock.now() + ms;
    for (let turn = 0; turn < 10_000; turn += 1) {
      const due = clock.nextDueAt();
      if (due === null || due > end) break;
      clock.set(Math.max(due, clock.now()));
    }
    clock.set(end);
  };
  return { clock, page, wait };
}

test('a shown page runs its timers on time and draws its pictures', () => {
  const { clock, page, wait } = openPage();
  const seen: [string, number][] = [];
  page.timers.setTimeout(() => seen.push(['timer', clock.now()]), 5);
  page.frames.request(() => seen.push(['picture', Math.round(clock.now())]));

  wait(100);

  expect(seen).toEqual([
    ['timer', 5],
    ['picture', Math.round(FRAME_MS)],
  ]);
});

test('a hidden page draws nothing until it is shown again', () => {
  const { page, wait } = openPage();
  const drawn: string[] = [];
  page.frames.request(() => drawn.push('asked before'));
  page.turn('hidden');
  page.frames.request(() => drawn.push('asked while hidden'));
  const calledOff = page.frames.request(() => drawn.push('called off'));
  page.frames.cancel(calledOff);
  wait(60_000);
  expect(drawn).toEqual([]);

  page.turn('shown');
  expect(drawn).toEqual([]);
  wait(2 * FRAME_MS);

  expect(drawn).toEqual(['asked before', 'asked while hidden']);
});

test.each([0, 1_767_000_000_000])(
  'the timers of a hidden page run once a second, in the order they were due (from %p)',
  (second) => {
    const { clock, page, wait } = openPage(second + 200.1);
    const seen: [string, number][] = [];
    const note = (name: string) => () => {
      seen.push([name, Math.round(clock.now() - second)]);
    };
    page.timers.setTimeout(note('second'), 700);
    page.timers.setTimeout(note('first'), 30);
    page.timers.setTimeout(note('on the second'), 1_799.9);
    page.turn('hidden');
    page.timers.setTimeout(note('later'), 850);

    wait(5_000);

    expect(seen).toEqual([
      ['first', 1_000],
      ['second', 1_000],
      ['later', 2_000],
      ['on the second', 2_000],
    ]);
  }
);

test('a chain of timers in a hidden page moves on once a second', () => {
  const { clock, page, wait } = openPage();
  const turns: number[] = [];
  const chain = {
    next(): void {
      turns.push(clock.now());
      page.timers.setTimeout(chain.next, 0);
    },
  };
  page.turn('hidden');
  page.timers.setTimeout(chain.next, 0);

  wait(3_500);

  expect(turns).toEqual([1_000, 2_000, 3_000]);
});

test('an interval that fell behind while the page slept runs once', () => {
  const { clock, page, wait } = openPage();
  const ticks: number[] = [];
  const interval = page.timers.setInterval(
    () => ticks.push(clock.now()),
    1_500
  );
  page.turn('asleep');
  wait(60_250);
  expect(ticks).toEqual([]);

  page.turn('shown');
  wait(2_000);
  page.timers.clearInterval(interval);
  wait(10_000);

  expect(ticks).toEqual([60_250, 61_500]);
});

test('a page that wakes up first does what it missed, then goes on', () => {
  const { clock, page, wait } = openPage();
  const seen: [string, number][] = [];
  const note = (name: string) => () => {
    seen.push([name, clock.now()]);
  };
  page.timers.setTimeout(note('due after 3 s'), 3_000);
  page.timers.setTimeout(note('due after 1 s'), 1_000);
  const calledOff = page.timers.setTimeout(note('called off'), 2_000);
  page.turn('asleep');
  page.hear(note('a message'));
  wait(30_000);
  page.timers.clearTimeout(calledOff);
  expect(seen).toEqual([]);

  page.turn('shown');
  wait(0);

  expect(seen).toEqual([
    ['a message', 30_000],
    ['due after 1 s', 30_000],
    ['due after 3 s', 30_000],
  ]);
});

test('a page that falls asleep again keeps the rest of what it missed', () => {
  const { page, wait } = openPage();
  const seen: string[] = [];
  page.timers.setTimeout(() => {
    seen.push('first');
    page.turn('asleep');
  }, 10);
  page.timers.setTimeout(() => seen.push('second'), 20);
  page.turn('asleep');
  wait(1_000);
  page.turn('shown');
  wait(5_000);
  expect(seen).toEqual(['first']);

  page.turn('hidden');
  wait(1_000);

  expect(seen).toEqual(['first', 'second']);
});

test('a page hears what arrives at once unless it sleeps', () => {
  const { page } = openPage();
  const heard: string[] = [];
  page.hear(() => heard.push('shown'));
  page.turn('hidden');
  page.hear(() => heard.push('hidden'));

  expect(heard).toEqual(['shown', 'hidden']);
});

test('calling off twice, or something that is over, changes nothing', () => {
  const { page, wait } = openPage();
  const seen: string[] = [];
  const timer = page.timers.setTimeout(() => seen.push('timer'), 5);
  const picture = page.frames.request(() => seen.push('picture'));
  page.timers.clearTimeout(timer);
  page.timers.clearTimeout(timer);
  page.frames.cancel(picture);
  page.frames.cancel(picture);
  page.turn('shown');
  wait(100);
  expect(seen).toEqual([]);
  expect(page.state()).toBe('shown');
});
