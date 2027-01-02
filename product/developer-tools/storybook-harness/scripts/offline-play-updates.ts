// @io-wall-ok storage coordination
import { assert } from '@platform/assert-shared/singleton';
import type { Page } from '@playwright/test';

type Fixture = { release: 'current' | 'broken' | 'next' };
export async function rejectBrokenUpdate(first: Page, fixture: Fixture) {
  fixture.release = 'broken';
  await first.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    const rejected = new Promise<void>((resolve) => {
      registration.addEventListener(
        'updatefound',
        () => {
          const worker = registration.installing;
          worker?.addEventListener('statechange', () => {
            if (worker.state === 'redundant') resolve();
          });
        },
        { once: true }
      );
    });
    await registration.update();
    await rejected;
  });
  fixture.release = 'current';
  const hasBrokenCache = await first.evaluate(async () =>
    (await caches.keys()).some((key) => key.startsWith('offline-play-broken-'))
  );
  assert.equals(
    hasBrokenCache,
    false,
    'broken service worker release must not persist cache'
  );
}
export async function verifyUpdate(page: Page, fixture: Fixture) {
  fixture.release = 'next';
  await page.evaluate(async () =>
    (await navigator.serviceWorker.ready).update().then(() => undefined)
  );
  await page.waitForFunction(
    async () => !!(await navigator.serviceWorker.ready).waiting
  );
  const old = await page.evaluate(async () =>
    (await caches.keys()).filter((key) => key.startsWith('offline-play-'))
  );
  assert.equals(
    old.length,
    2,
    'Both releases must survive while the page is open'
  );
  await page.evaluate(async () =>
    (await navigator.serviceWorker.ready).waiting?.postMessage(
      'apply-game-update'
    )
  );
  await page.waitForFunction(async () => {
    const running = await caches.match('/running', {
      cacheName: 'offline-running',
    });
    return (await running?.text())?.startsWith('offline-play-next-');
  });
  const kept = await page.evaluate(async () =>
    (await caches.keys()).filter((key) => key.startsWith('offline-play-'))
  );
  assert.equals(
    kept.join(),
    old.join(),
    'A page still open on the release before must keep its files'
  );
  fixture.release = 'current';
}
export async function waitForInstallation(first: Page) {
  await first.waitForFunction(() =>
    navigator.serviceWorker.controller?.scriptURL.endsWith('/offline-play.js')
  );
}
