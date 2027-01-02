// @io-wall-ok timers
import { expect, test } from 'bun:test';
import { createFileArrivals } from '@platform/async-shared/arriving-files';
import { installForegroundWork } from '@platform/clock-shared/foreground-work';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { preloadOpening } from '@platform/ui-recovery-client/opening';
import { evaluateOpeningStages } from '@product/app-root-client/evaluate-opening-stages';
import { evaluateStagesWhenQuiet } from '@product/app-root-client/warm-staged-modules';

async function drain(): Promise<void> {
  for (let step = 0; step < 4; step++) await Promise.resolve();
}

function downloads() {
  const asked: string[] = [];
  const arrives = createFileArrivals({
    timers: createHarnessClock().timers,
    monotonicNow: () => 0,
    isHere: () => false,
    prepare: () => undefined,
    request: async (url) => {
      asked.push(url);
      return new Response('');
    },
  });
  return { arrives, asked };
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
  const { arrives, asked } = downloads();
  const evaluated: string[] = [];
  const done = evaluateOpeningStages(
    page,
    time.timers,
    async (url) => {
      evaluated.push(url);
    },
    { arrives }
  );
  expect(asked).toEqual(['/vendor.js', '/opening.js']);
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
  const { arrives, asked } = downloads();
  const evaluated: string[] = [];
  await evaluateOpeningStages(
    page,
    createHarnessClock().timers,
    async (url) => {
      evaluated.push(url);
    },
    { arrives }
  );
  expect(evaluated).toEqual([]);
  expect(asked).toEqual([]);
});

test('navigation can share downloads with the opening without evaluating them early', async () => {
  const page = documentNaming('/search.js,/search.css');
  const { arrives, asked } = downloads();
  preloadOpening(page, undefined, arrives);
  expect(asked).toEqual(['/search.js', '/search.css']);
  const evaluated: string[] = [];
  const time = createHarnessClock();
  const done = evaluateOpeningStages(
    page,
    time.timers,
    async (url) => {
      evaluated.push(url);
    },
    { arrives }
  );
  await drain();
  time.clock.advance(0);
  await done;
  expect(evaluated).toEqual(['/search.js']);
  expect(asked).toEqual(['/search.js', '/search.css']);
});

test('a task scheduler can yield between imports without nesting timers', async () => {
  const page = documentNaming('/vendor.js /opening.js');
  const order: string[] = [];
  await evaluateOpeningStages(
    page,
    createHarnessClock().timers,
    async (url) => order.push(url),
    {
      arrives: downloads().arrives,
      yieldTask: async () => {
        order.push('yield');
      },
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
    async (url) => {
      evaluated.push(url);
    },
    downloads()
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
  const { arrives, asked } = downloads();
  const evaluated: string[] = [];
  const done = evaluateOpeningStages(
    page,
    time.timers,
    async (url) => {
      evaluated.push(url);
    },
    { arrives }
  );
  expect(asked).toEqual(['/games.js', '/games.css']);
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
    const { arrives, asked } = downloads();
    expect(() => preloadOpening(page, undefined, arrives)).toThrow(
      'Invalid opening asset path'
    );
    expect(asked).toEqual([]);
  }
  const page = documentNaming('/assets/board-A1.js,/assets/board-B2.css');
  expect(
    preloadOpening(page, undefined, downloads().arrives)
      .flat()
      .map(({ url }) => url)
  ).toEqual(['/assets/board-A1.js']);
});

test('refuses cross-origin resource bases before asking for any file', () => {
  const page = documentNaming('/assets/first.js');
  const base = page.createElement('base');
  base.href = 'https://other.invalid/assets/';
  page.head.append(base);
  const { arrives, asked } = downloads();
  expect(() => preloadOpening(page, undefined, arrives)).toThrow();
  expect(asked).toEqual([]);
});

async function settle(): Promise<void> {
  for (let turn = 0; turn < 3; turn += 1) await Bun.sleep(1);
}

test('idle warmup starts only the current group, and a real navigation can overtake it', async () => {
  const page = documentNaming('/one.js,/one.css /two.js /three.js');
  const first = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const { arrives, asked } = downloads();
  const done = evaluateStagesWhenQuiet(
    page,
    'opening-stages',
    async (url) => {
      if (url !== '/one.js') return;
      first.resolve();
      await resume.promise;
    },
    arrives
  );
  await first.promise;
  const early = [...asked];
  preloadOpening(page, undefined, arrives);
  const onDemand = [...asked];
  resume.resolve();
  await done;
  expect(early).toEqual(['/one.js', '/one.css']);
  expect(onDemand).toEqual(['/one.js', '/one.css', '/two.js', '/three.js']);
  expect(asked).toEqual(onDemand);
});

test('code warmed for later waits while someone is using the app, and stops again when they return', async () => {
  const page = documentNaming('/chess.js /pong.js /hearts.js');
  const { clock, timers } = createHarnessClock();
  const foreground = installForegroundWork(clock, timers, () => undefined);
  const evaluated: string[] = [];
  const pass = async (ms: number): Promise<void> => {
    clock.advance(ms);
    await settle();
  };
  try {
    const release = foreground.hold();
    const done = evaluateStagesWhenQuiet(
      page,
      'opening-stages',
      async (url) => evaluated.push(url),
      downloads().arrives
    );
    await settle();
    await pass(5_000);
    expect(evaluated).toEqual([]);
    release();
    await pass(40);
    expect(evaluated.length).toBeGreaterThan(0);
    const releaseAgain = foreground.hold();
    await settle();
    const soFar = evaluated.length;
    await pass(5_000);
    expect(evaluated.length).toBeLessThanOrEqual(soFar);
    releaseAgain();
    for (let turn = 0; turn < 6; turn += 1) await pass(40);
    await done;
    expect(evaluated).toEqual(['/chess.js', '/pong.js', '/hearts.js']);
  } finally {
    foreground.dispose();
  }
});
