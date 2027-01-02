// @io-wall-ok timers
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { runInThisContext } from 'node:vm';
import { eventConstructor } from '@platform/bun-test-solid-client/native-event';
import {
  canHoldScreen,
  type HeldRestartPage,
  restartBehindHeldScreen,
} from '@platform/ui-shared/held-screen';
import {
  contentOnScreen,
  heldScreenScript,
} from '@platform/ui-shared/held-screen-page';

const PageEvent = eventConstructor(window);
const BROWSER = { PageRevealEvent: 1, CSSViewTransitionRule: 1 };
const QUIET_TICKS = 5;
const ticks: (() => void)[] = [];
const { setInterval: realSetInterval } = window;

beforeEach(() => {
  Reflect.set(window, 'setInterval', (run: () => void) => ticks.push(run));
  const root = document.documentElement;
  Object.defineProperty(root, 'clientHeight', {
    value: 100,
    configurable: true,
  });
  Object.defineProperty(root, 'clientWidth', {
    value: 100,
    configurable: true,
  });
});

afterEach(() => {
  Reflect.set(window, 'setInterval', realSetInterval);
  ticks.length = 0;
  sessionStorage.clear();
  document.head.replaceChildren();
  document.body.replaceChildren();
});

async function tick(times: number) {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
  for (let time = 0; time < times; time += 1) ticks.at(-1)?.();
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
}

function leave(
  change: Partial<HeldRestartPage> = {},
  href = 'https://a.test/more'
) {
  const opened: string[] = [];
  const isHeld = restartBehindHeldScreen({
    window: BROWSER,
    document,
    isVisible: true,
    location: { href, replace: (to) => void opened.push(String(to)) },
    onSwap: () => undefined,
    storage: {
      get: (key) => sessionStorage.getItem(key),
      set: (key, value) => sessionStorage.setItem(key, value),
    },
    ...change,
  });
  return { isHeld, opened };
}

function transition() {
  const end = Promise.withResolvers<void>();
  const skips = { count: 0 };
  return {
    skips,
    get ready() {
      return Promise.reject(new Error('skipped'));
    },
    finished: end.promise,
    skipTransition: () => {
      skips.count += 1;
      end.resolve();
    },
  };
}

function open(viewTransition: unknown) {
  document.head.replaceChildren();
  runInThisContext(heldScreenScript());
  window.dispatchEvent(
    Object.assign(new PageEvent('pagereveal'), { viewTransition })
  );
}

function show<Tag extends 'p' | 'button'>(tag: Tag, text: string) {
  const element = document.createElement(tag);
  element.textContent = text;
  element.getBoundingClientRect = () => new DOMRect(0, 0, 10, 10);
  document.body.append(element);
  return element;
}

const ready = () => document.dispatchEvent(new Event('product-ready'));
const styleCount = () => document.head.querySelectorAll('style').length;

test('the old screen stays until the next release is ready and has settled', async () => {
  show('p', 'Settings');
  expect(leave()).toEqual({ isHeld: true, opened: ['https://a.test/more'] });
  const held = transition();
  open(held);
  expect(styleCount()).toBe(1);
  await tick(QUIET_TICKS * 2);
  expect(held.skips.count).toBe(0);
  ready();
  await tick(QUIET_TICKS - 1);
  expect(held.skips.count).toBe(0);
  await tick(1);
  expect(held.skips.count).toBe(1);
  expect(styleCount()).toBe(0);
});

test('the old screen stays while its text or the opening page is still there', async () => {
  const list = show('p', '0123456789');
  expect(contentOnScreen()).toEqual([10, 0]);
  leave();
  list.textContent = '01234567';
  const held = transition();
  open(held);
  ready();
  await tick(QUIET_TICKS * 2);
  expect(held.skips.count).toBe(0);
  list.textContent = '012345678';
  const opening = document.createElement('div');
  opening.setAttribute('data-startup-shell', '');
  document.body.append(opening);
  await tick(QUIET_TICKS * 2);
  expect(held.skips.count).toBe(0);
  opening.remove();
  await tick(QUIET_TICKS);
  expect(held.skips.count).toBe(1);
});

test('only what is in sight counts as content', () => {
  const below = show('p', 'below');
  below.getBoundingClientRect = () => new DOMRect(0, 500, 10, 10);
  const inert = show('p', 'inert');
  inert.setAttribute('inert', '');
  show('p', 'seen');
  expect(contentOnScreen()).toEqual([4, 0]);
});

test('only one opening is held, and an ordinary one never', () => {
  open(transition());
  expect(styleCount()).toBe(0);
  leave();
  open(null);
  expect(styleCount()).toBe(0);
  open(transition());
  expect(styleCount()).toBe(0);
});

test('someone who scrolls or presses gets the app once half of it is there', async () => {
  const button = show('button', '0123456789');
  let presses = 0;
  button.addEventListener('click', () => {
    presses += 1;
  });
  leave();
  button.textContent = '01234';
  const held = transition();
  open(held);
  const { elementFromPoint } = document;
  document.elementFromPoint = (x, y) => (x === 5 && y === 7 ? button : null);
  window.dispatchEvent(new PageEvent('wheel'));
  document.documentElement.dispatchEvent(
    new MouseEvent('click', { clientX: 5, clientY: 7, bubbles: true })
  );
  await tick(QUIET_TICKS);
  expect([held.skips.count, presses]).toEqual([0, 0]);
  ready();
  await tick(1);
  document.elementFromPoint = elementFromPoint;
  expect([held.skips.count, presses]).toEqual([1, 1]);
});

test('a page that cannot be held is left to an ordinary restart', () => {
  expect(canHoldScreen(BROWSER)).toBe(true);
  expect(canHoldScreen({ PageRevealEvent: 1 })).toBe(false);
  const refused = { isHeld: false, opened: [] };
  expect(leave({ window: {} })).toEqual(refused);
  expect(leave({ isVisible: false })).toEqual(refused);
  expect(leave({}, 'https://a.test/more#top')).toEqual(refused);
  expect(leave({ storage: { get: () => null, set: () => undefined } })).toEqual(
    refused
  );
  expect(styleCount()).toBe(0);
});
