import { expect, test } from 'bun:test';
import { evaluateOpeningStages } from '@libs/app-root-client-ts/evaluate-opening-stages';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { preloadOpening } from '@pkgs/ui-recovery-client-ts/opening';

async function drain(): Promise<void> {
  for (let step = 0; step < 4; step++) await Promise.resolve();
}

function documentNaming(content: string): Document {
  const page = document.implementation.createHTMLDocument('');
  const meta = page.createElement('meta');
  meta.name = 'opening-stages';
  meta.content = content;
  page.head.append(meta);
  return page;
}

test('every chunk is fetched at once and each is evaluated in its own task, in order', async () => {
  const page = documentNaming('/vendor.js /opening.js');
  const time = createHarnessClock();
  const evaluated: string[] = [];
  const done = evaluateOpeningStages(
    page,
    time.timers,
    (url) =>
      new Promise<void>((resolve) => {
        evaluated.push(url);

        resolve();
      })
  );
  expect(
    [...page.querySelectorAll('link[rel="modulepreload"]')].map((link) =>
      link.getAttribute('href')
    )
  ).toEqual(['/vendor.js', '/opening.js']);
  await drain();
  expect(evaluated).toEqual(['/vendor.js']);
  time.clock.advance(0);
  await drain();
  expect(evaluated).toEqual(['/vendor.js', '/opening.js']);
  time.clock.advance(0);
  await done;
});

test('a document that names no chunks has nothing to evaluate', async () => {
  const page = document.implementation.createHTMLDocument('');
  const evaluated: string[] = [];
  await evaluateOpeningStages(
    page,
    createHarnessClock().timers,
    (url) =>
      new Promise<void>((resolve) => {
        evaluated.push(url);

        resolve();
      })
  );
  expect(evaluated).toEqual([]);
  expect(page.querySelector('link')).toBeNull();
});

test('navigation can share downloads with the opening without evaluating them early', async () => {
  const page = documentNaming('/search.js,/search.css');
  preloadOpening(page);
  const links = page.head.querySelectorAll('link');
  expect(links.length).toBe(2);
  const evaluated: string[] = [];
  const time = createHarnessClock();
  const done = evaluateOpeningStages(
    page,
    time.timers,
    (url) =>
      new Promise<void>((resolve) => {
        evaluated.push(url);

        resolve();
      })
  );
  await drain();
  time.clock.advance(0);
  await done;
  expect(evaluated).toEqual(['/search.js']);
  expect(page.head.querySelectorAll('link').length).toBe(2);
  expect(page.head.querySelector('link')).toBe(links.item(0));
});

test('a task scheduler can yield between imports without nesting timers', async () => {
  const page = documentNaming('/vendor.js /opening.js');
  const order: string[] = [];
  await evaluateOpeningStages(
    page,
    createHarnessClock().timers,
    (url) => {
      order.push(url);
      return Promise.resolve();
    },
    {
      yieldTask: () =>
        new Promise<void>((resolve) => {
          order.push('yield');

          resolve();
        }),
    }
  );
  expect(order).toEqual(['/vendor.js', 'yield', '/opening.js', 'yield']);
});

test('chunks named together for a later load share a task', async () => {
  const page = documentNaming('/rules.js,/art.js /games.js');
  const time = createHarnessClock();
  const evaluated: string[] = [];
  const done = evaluateOpeningStages(
    page,
    time.timers,
    (url) =>
      new Promise<void>((resolve) => {
        evaluated.push(url);

        resolve();
      })
  );
  await drain();
  expect(evaluated).toEqual(['/rules.js', '/art.js']);
  time.clock.advance(0);
  await drain();
  expect(evaluated).toEqual(['/rules.js', '/art.js', '/games.js']);
  time.clock.advance(0);
  await done;
});

test('staged styles start downloading with scripts without being imported as scripts', async () => {
  const page = documentNaming('/games.js,/games.css');
  const time = createHarnessClock();
  const evaluated: string[] = [];
  const done = evaluateOpeningStages(
    page,
    time.timers,
    (url) =>
      new Promise<void>((resolve) => {
        evaluated.push(url);

        resolve();
      })
  );
  const style = page.querySelector<HTMLLinkElement>('link[rel="preload"]');
  expect(style?.as).toBe('style');
  expect(style?.getAttribute('href')).toBe('/games.css');
  await drain();
  expect(evaluated).toEqual(['/games.js']);
  time.clock.advance(0);
  await done;
});

test('rejects an invalid stage before preloading any of the requested assets', () => {
  for (const path of [
    '//other.invalid/file.js',
    '/../file.js',
    '/assets/%2e%2e/file.js',
    '/assets/not-code.txt',
    'https://other.invalid/a.js',
    '/assets/part.js?unplanned',
  ]) {
    const page = documentNaming('/assets/first.js ' + path);
    expect(() => preloadOpening(page)).toThrow('Invalid opening asset path');
    expect(page.querySelectorAll('link')).toHaveLength(0);
  }
  const page = documentNaming('/assets/board-A1.js,/assets/board-B2.css');
  expect(
    preloadOpening(page)
      .flat()
      .map(({ url }) => url)
  ).toEqual(['/assets/board-A1.js']);
});

test('refuses cross-origin resource bases before inserting preload links', () => {
  const page = documentNaming('/assets/first.js');
  const base = page.createElement('base');
  base.href = 'https://other.invalid/assets/';
  page.head.append(base);
  expect(() => preloadOpening(page)).toThrow();
  expect(page.querySelector('link')).toBeNull();
});
