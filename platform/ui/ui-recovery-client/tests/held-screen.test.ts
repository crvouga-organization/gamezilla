import { afterEach, expect, test } from 'bun:test';
import { runInThisContext } from 'node:vm';
import { eventConstructor } from '@platform/bun-test-solid-client/native-event';
import {
  canHoldScreen,
  contentOnScreen,
  type HeldRestartPage,
  heldScreenScript,
  restartBehindHeldScreen,
} from '@platform/ui-recovery-client/held-screen';

const PageEvent = eventConstructor(window);
const BROWSER = { PageRevealEvent: 1, CSSViewTransitionRule: 1 };

afterEach(() => {
  sessionStorage.clear();
  document.head.replaceChildren();
  document.body.replaceChildren();
});

function leave(
  change: Partial<HeldRestartPage> = {},
  href = 'https://a.test/more'
) {
  const opened: string[] = [];
  const { hash } = new URL(href);
  const isHeld = restartBehindHeldScreen({
    window: BROWSER,
    document,
    location: { href, hash, replace: (to) => void opened.push(String(to)) },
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
    ready: Promise.resolve(),
    finished: end.promise,
    skipTransition: () => {
      skips.count += 1;
      end.resolve();
    },
  };
}

function open(viewTransition: unknown) {
  runInThisContext(heldScreenScript());
  window.dispatchEvent(
    Object.assign(new PageEvent('pagereveal'), { viewTransition })
  );
}

function showOnScreen(element: HTMLElement) {
  element.getBoundingClientRect = () => new DOMRect(0, 0, 10, 10);
}

const styleCount = () => document.head.querySelectorAll('style').length;

test('the screen stays until the next release has settled, and leaves nothing behind', async () => {
  expect(leave()).toEqual({ isHeld: true, opened: ['https://a.test/more'] });
  document.head.replaceChildren();
  const held = transition();
  open(held);
  expect(styleCount()).toBe(1);
  await Bun.sleep(300);
  expect(held.skips.count).toBe(0);
  document.dispatchEvent(new Event('product-ready'));
  await Bun.sleep(150);
  document.body.append('arrived');
  await Bun.sleep(150);
  expect(held.skips.count).toBe(0);
  await Bun.sleep(200);
  expect(held.skips.count).toBe(1);
  expect(styleCount()).toBe(0);
});

test('only one opening is held, and an ordinary one never', () => {
  const ordinary = transition();
  open(ordinary);
  expect(styleCount()).toBe(0);
  leave();
  document.head.replaceChildren();
  open(null);
  expect(styleCount()).toBe(0);
  open(transition());
  expect(styleCount()).toBe(0);
});

test('the picture stays while the old content is still missing', async () => {
  document.body.append('0123456789');
  expect(contentOnScreen()[0]).toBe(0);
  const list = document.createElement('p');
  list.textContent = '0123456789';
  showOnScreen(list);
  document.body.replaceChildren(list);
  expect(contentOnScreen()[0]).toBe(10);
  leave();
  list.textContent = '01234567';
  const held = transition();
  open(held);
  document.dispatchEvent(new Event('product-ready'));
  await Bun.sleep(400);
  expect(held.skips.count).toBe(0);
  list.textContent = '012345678';
  await Bun.sleep(400);
  expect(held.skips.count).toBe(1);
});

test('someone who scrolls or presses sees the app as soon as most of it is there', async () => {
  const button = document.createElement('button');
  button.textContent = '0123456789';
  showOnScreen(button);
  document.body.append(button);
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
    new window.MouseEvent('click', { clientX: 5, clientY: 7, bubbles: true })
  );
  await Bun.sleep(50);
  expect([held.skips.count, presses]).toEqual([0, 0]);
  document.dispatchEvent(new Event('product-ready'));
  await Bun.sleep(100);
  document.elementFromPoint = elementFromPoint;
  expect([held.skips.count, presses]).toEqual([1, 1]);
});

test('a page that cannot be held is left to an ordinary restart', () => {
  expect(canHoldScreen(BROWSER)).toBe(true);
  expect(canHoldScreen({ PageRevealEvent: 1 })).toBe(false);
  const refused = { isHeld: false, opened: [] };
  expect(leave({ window: {} })).toEqual(refused);
  expect(leave({}, 'https://a.test/more#top')).toEqual(refused);
  expect(leave({ storage: { get: () => null, set: () => undefined } })).toEqual(
    refused
  );
  expect(styleCount()).toBe(0);
});
