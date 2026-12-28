import { expect, test } from 'bun:test';
import {
  controlBehind,
  replayOnReplacement,
} from '@apps/stack/replay-cold-action';

function screen() {
  const taps: string[] = [];
  const button = (name: string) => ({ click: () => void taps.push(name) });
  let shown: { click(): void } | null = null;
  let changed: (() => void) | null = null;
  let expire: () => void = () => undefined;
  return {
    taps,
    button,
    ports: {
      find: () => shown,
      watch: (listener: () => void) => {
        changed = listener;
        return () => {
          changed = null;
        };
      },
      after: (_ms: number, run: () => void) => {
        expire = run;
      },
    },
    show(next: { click(): void } | null) {
      shown = next;
      changed?.();
    },
    expire: () => expire(),
  };
}

// regression: first-visit-tap-clicks-the-screen-it-came-from
test('a tap made on the first screen reaches the app that replaces it, once', () => {
  const page = screen();
  const cold = page.button('cold');
  page.show(cold);
  replayOnReplacement(cold, page.ports);
  page.show(cold);
  page.show(null);
  expect(page.taps).toEqual([]);

  page.show(page.button('full'));
  page.show(page.button('full again'));
  expect(page.taps).toEqual(['full']);
});

test('the control of the app is never the one of the screen in front of it', () => {
  const [front, inFront, inFrontToo, behind] = [
    document.createElement('main'),
    document.createElement('button'),
    document.createElement('button'),
    document.createElement('button'),
  ];
  front.append(inFront, inFrontToo);
  expect(controlBehind(front, [inFront, inFrontToo])).toBeNull();
  expect(controlBehind(front, [inFront, inFrontToo, behind])).toBe(behind);
  expect(controlBehind(null, [behind])).toBe(behind);
});

test('a tap whose control never appears is dropped, not made later', () => {
  const page = screen();
  replayOnReplacement(page.button('cold'), page.ports);
  page.expire();
  page.show(page.button('full'));
  expect(page.taps).toEqual([]);
});

test('restoring a tab waits for a replacement and does not add a second press', () => {
  const page = screen();
  const cold = page.button('cold');
  const warm = page.button('warm');
  page.show(cold);
  const resumed: Array<{ click(): void }> = [];
  replayOnReplacement(cold, page.ports, (target) => resumed.push(target));
  page.show(cold);
  page.show(null);
  expect(resumed).toEqual([]);
  page.show(warm);
  page.show(page.button('another'));
  expect(resumed).toEqual([warm]);
  expect(page.taps).toEqual([]);
});
