import { expect, test } from 'bun:test';
import { afterPaint, type FramePort } from '@platform/clock-client/solid';
import { createHarnessPage } from '@platform/clock-shared/simulated-page';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import {
  harnessFramePort,
  inAHurry,
  letPagesDraw,
  showWindow,
} from '@product/test-world-harness/harness-frame-port';

const LONGEST_REFRESH_MS = 17;

async function openDisplay() {
  const session = await virtualTimeRuntime().open('a display');
  const { underlying } = session.scheduler;
  const page = createHarnessPage({
    clock: underlying.clock,
    timers: session.ports.timers,
  });
  const frame: FramePort = harnessFramePort(underlying, page);
  return {
    frame,
    page,
    timers: page.timers,
    scheduler: underlying,
    now: () => underlying.clock.now(),
    drawn: () => letPagesDraw(underlying, session.advanceTime),
    advance: session.advanceTime,
    [Symbol.asyncDispose]: session.dispose,
  };
}

test('what waits for the picture runs after the next refresh, as in a browser', async () => {
  await using display = await openDisplay();
  const order: string[] = [];
  afterPaint(display.frame, display.timers, () => order.push('after'));
  order.push('at once');
  await display.advance(0);
  expect(order).toEqual(['at once']);

  await display.advance(LONGEST_REFRESH_MS);

  expect(order).toEqual(['at once', 'after']);
});

test('whoever looks at a page sees everything that waited for its picture', async () => {
  await using display = await openDisplay();
  const { frame, timers } = display;
  let stage = 0;
  afterPaint(frame, timers, () => {
    stage = 1;
    afterPaint(frame, timers, () => {
      stage = 2;
    });
  });

  await display.drawn();

  expect(stage).toBe(2);
  expect(display.now()).toBeLessThanOrEqual(2 * LONGEST_REFRESH_MS);
});

test('looking at a page takes no time when nothing waits for a picture', async () => {
  await using display = await openDisplay();

  await display.drawn();

  expect(display.now()).toBe(0);
});

test('nobody waits for an animation to end', async () => {
  await using display = await openDisplay();
  const film = {
    pictures: 0,
    draw(): void {
      film.pictures += 1;
      display.frame.request(film.draw);
    },
  };
  display.frame.request(film.draw);
  await display.drawn();
  const seen = display.now();

  await display.drawn();

  expect(display.now()).toBe(seen);
  expect(film.pictures).toBe(1);
});

test('a person in a hurry does not wait for the picture', async () => {
  await using display = await openDisplay();
  let isDrawn = false;
  afterPaint(display.frame, display.timers, () => {
    isDrawn = true;
  });

  await inAHurry(display.scheduler, display.drawn);
  expect(isDrawn).toBe(false);

  await display.drawn();
  expect(isDrawn).toBe(true);
});

test('nobody waits for the picture of a page that nobody sees', async () => {
  await using display = await openDisplay();
  let isDrawn = false;
  afterPaint(display.frame, display.timers, () => {
    isDrawn = true;
  });
  display.page.turn('hidden');
  await display.drawn();
  expect(display.now()).toBe(0);
  await display.advance(60_000);
  expect(isDrawn).toBe(false);

  display.page.turn('shown');
  await display.drawn();

  expect(isDrawn).toBe(true);
});

test('work that was called off is not waited for', async () => {
  await using display = await openDisplay();
  const stop = afterPaint(display.frame, display.timers, () => undefined);
  stop();

  await display.drawn();

  expect(display.now()).toBe(0);
});

function paintsOf(
  name: string,
  seen: string[]
): Parameters<typeof showWindow>[0] {
  return {
    requestAnimationFrame: () => seen.push(name),
    cancelAnimationFrame: () => undefined,
  };
}

test('the window draws when the simulated display does', async () => {
  await using display = await openDisplay();
  const seen: string[] = [];
  const view = paintsOf('the real display', seen);
  const goBack = showWindow(view, display.scheduler, display.timers);
  view.requestAnimationFrame(() => seen.push(`drawn at ${display.now()}`));
  expect(seen).toEqual([]);

  await display.drawn();

  expect(seen).toHaveLength(1);
  expect(display.now()).toBeGreaterThan(0);
  expect(display.now()).toBeLessThanOrEqual(LONGEST_REFRESH_MS);
  goBack();
  view.requestAnimationFrame(() => undefined);
  expect(seen.at(-1)).toBe('the real display');
});

test('a window follows the latest world until that world ends', async () => {
  await using earlier = await openDisplay();
  await using later = await openDisplay();
  const seen: string[] = [];
  const view = paintsOf('the real display', seen);
  const endEarlier = showWindow(view, earlier.scheduler, earlier.timers);
  const endLater = showWindow(view, later.scheduler, later.timers);
  endEarlier();
  view.requestAnimationFrame(() => seen.push('later'));
  await earlier.advance(LONGEST_REFRESH_MS);
  expect(seen).toEqual([]);
  await later.advance(LONGEST_REFRESH_MS);
  expect(seen).toEqual(['later']);

  endLater();
  view.requestAnimationFrame(() => undefined);

  expect(seen).toEqual(['later', 'the real display']);
});
