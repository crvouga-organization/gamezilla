import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { createQuickMatchVisit } from '@product/spaces-client/quick-match-visit';
import { createRoot, createSignal, flush } from 'solid-js';

function browser() {
  const device = createControllableLifecycle();
  const { clock, timers } = createHarnessClock();
  const [currentHref, setHref] = createSignal('/search');
  const [currentActor, setActor] = createSignal('alice');
  const { visit, dispose } = createRoot((dispose) => ({
    visit: createQuickMatchVisit(),
    dispose,
  }));
  const at = (href: string) => {
    setHref(href);
    flush();
  };
  const find = (visitId = 'one') =>
    visit.prepare({
      gameId: 'table',
      actorId: 'alice',
      currentActor,
      currentHref,
      visitId,
      format: { players: 4, pace: { turnSeconds: 30 } },
      clock,
      timers,
      lifecycle: device.lifecycle,
    });
  const pending = (visitId?: string) => {
    const href = present(find(visitId)?.('home'), 'fresh online press');
    at(href);
    return present(visit.target('home', 'table'), 'exact target');
  };
  return {
    ...device,
    clock,
    setActor,
    at,
    find,
    pending,
    visit,
    [Symbol.dispose]: dispose,
  };
}

test('an exact visit requires an in-app press, a matching screen and a single claim', () => {
  using page = browser();
  const target = page.pending();
  const { visit } = page;
  expect(target.href).toBe('/space/home?game=table&play=person&visit=one');
  expect(visit.target('away', 'table')).toBeNull();
  expect(visit.target('home', 'other')).toBeNull();
  expect(visit.take(target)).toBe(false);
  using opened = browser();
  opened.at(target.href);
  expect(opened.visit.target('home', 'table')).toBeNull();
  opened.visit.arrive(target);
  expect(opened.visit.take(target)).toBe(false);
  visit.arrive(target);
  flush();
  expect(visit.ready()).toBe(target);
  expect(visit.take(target)).toBe(true);
  expect(visit.take(target)).toBe(false);
  flush();
  expect(visit.ready()).toBeNull();
  expect(visit.target('home', 'table')).toBeNull();
});

test('a newer press replaces an older destination without letting stale work consume it', () => {
  using page = browser();
  const old = page.find();
  const first = page.pending('two');
  page.visit.arrive(first);
  const next = page.pending('three');
  page.visit.arrive(next);
  expect(old?.('home')).toBeUndefined();
  expect(page.visit.take(first)).toBe(false);
  expect(page.visit.take(next)).toBe(true);
});

test('an offline press cannot become a search on reconnect', () => {
  using page = browser();
  page.setOnline(false);
  const offline = page.find();
  page.setOnline(true);
  expect(offline?.('home')).toBeUndefined();
  page.setForeground(false);
  const hidden = page.find();
  page.setForeground(true);
  expect(hidden?.('home')).toBeUndefined();
});

type Page = ReturnType<typeof browser>;
const interruptions = {
  reconnect(page: Page) {
    page.setOnline(false);
    page.setOnline(true);
  },
  background(page: Page) {
    page.setForeground(false);
    page.setForeground(true);
  },
  timeout(page: Page) {
    page.clock.advance(15_000);
  },
  transfer(page: Page) {
    page.setActor('bob');
    flush();
    page.setActor('alice');
    flush();
  },
  departure(page: Page) {
    page.at('/profile');
    page.at('/search');
  },
};

for (const [event, interrupt] of Object.entries(interruptions)) {
  test(`${event} cancels an unfinished space handoff`, () => {
    using page = browser();
    const route = page.find();
    flush();
    interrupt(page);
    expect(route?.('home')).toBeUndefined();
  });
  test(`${event} invalidates a waiting request even after returning to its URL`, () => {
    using page = browser();
    const target = page.pending();
    page.visit.arrive(target);
    interrupt(page);
    page.at(target.href);
    expect(page.visit.ready()).toBeNull();
    expect(page.visit.take(target)).toBe(false);
    expect(page.visit.target('home', 'table')).toBeNull();
  });
}
