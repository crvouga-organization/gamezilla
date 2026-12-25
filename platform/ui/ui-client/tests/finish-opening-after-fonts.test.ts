import { expect, test } from 'bun:test';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import {
  finishOpeningAfterFonts,
  OPENING_FONT_WAIT_MS,
} from '@pkgs/ui-root-shared-ts/fonts';

const flush = async () => {
  for (let step = 0; step < 8; step++) await Promise.resolve();
};

// regression: startup-font-handoff-shift
test('the route stays hidden until body and heading faces load', async () => {
  const body = Promise.withResolvers<FontFace[]>();
  const display = Promise.withResolvers<FontFace[]>();
  const requested: string[] = [];
  let revealed = false;
  const stop = finishOpeningAfterFonts({
    fonts: {
      ready: Promise.resolve(document.fonts),
      load: (font) => {
        requested.push(font);
        return font.includes('Fredoka') ? display.promise : body.promise;
      },
    },
    timers: createHarnessClock().timers,
    finish: () => {
      revealed = true;
    },
  });
  await flush();
  expect(revealed).toBe(false);
  expect(new Set(requested.map((font) => font.split(' ')[0]))).toEqual(
    new Set(['400', '600', '700'])
  );
  expect(requested.some((font) => font.includes('Fredoka'))).toBe(true);
  expect(requested.some((font) => font.includes('Nunito Sans'))).toBe(true);
  expect(requested.every((font) => !font.includes(','))).toBe(true);
  body.resolve([]);
  await flush();
  expect(revealed).toBe(false);
  display.resolve([]);
  await flush();
  expect(revealed).toBe(true);
  stop?.();
});

test('a cancelled handoff cannot reveal a disposed route after fonts arrive', async () => {
  const held = Promise.withResolvers<FontFace[]>();
  let revealed = false;
  const stop = finishOpeningAfterFonts({
    fonts: { ready: Promise.resolve(document.fonts), load: () => held.promise },
    timers: createHarnessClock().timers,
    finish: () => {
      revealed = true;
    },
  });
  stop?.();
  held.resolve([]);
  await flush();
  expect(revealed).toBe(false);
});

test('failed font requests reveal the app with fallback text', async () => {
  let revealed = false;
  const stop = finishOpeningAfterFonts({
    fonts: {
      ready: Promise.resolve(document.fonts),
      load: () => Promise.reject(new Error('font unavailable')),
    },
    timers: createHarnessClock().timers,
    finish: () => {
      revealed = true;
    },
  });
  await flush();
  expect(revealed).toBe(true);
  stop?.();
});

// regression: splash-stuck-on-slow-font
test('a font download that never answers reveals the app with fallback text', async () => {
  const time = createHarnessClock();
  let revealed = false;
  const stop = finishOpeningAfterFonts({
    fonts: {
      ready: Promise.resolve(document.fonts),
      load: () => new Promise<FontFace[]>(() => undefined),
    },
    timers: time.timers,
    finish: () => {
      revealed = true;
    },
  });
  time.clock.advance(OPENING_FONT_WAIT_MS - 1);
  await flush();
  expect(revealed).toBe(false);
  time.clock.advance(1);
  expect(revealed).toBe(true);
  stop?.();
});

test('a late font does not schedule a second reveal after the deadline', async () => {
  const time = createHarnessClock();
  const held = Promise.withResolvers<FontFace[]>();
  let reveals = 0;
  finishOpeningAfterFonts({
    fonts: { ready: Promise.resolve(document.fonts), load: () => held.promise },
    timers: time.timers,
    finish: () => {
      reveals += 1;
    },
  });
  time.clock.advance(OPENING_FONT_WAIT_MS);
  held.resolve([]);
  await flush();
  expect(reveals).toBe(1);
});

test('a cancelled handoff stops its wait for slow fonts', () => {
  const time = createHarnessClock();
  let revealed = false;
  const stop = finishOpeningAfterFonts({
    fonts: {
      ready: Promise.resolve(document.fonts),
      load: () => new Promise<FontFace[]>(() => undefined),
    },
    timers: time.timers,
    finish: () => {
      revealed = true;
    },
  });
  stop?.();
  time.clock.advance(OPENING_FONT_WAIT_MS);
  expect(revealed).toBe(false);
  expect(time.clock.pendingOneShotCount()).toBe(0);
});

test('already-loaded route fonts reveal synchronously without waiting on timers', () => {
  const time = createHarnessClock();
  let revealed = false;
  finishOpeningAfterFonts({
    fonts: {
      ready: Promise.resolve(document.fonts),
      check: () => true,
      load: () => new Promise<FontFace[]>(() => undefined),
    },
    timers: time.timers,
    finish: () => {
      revealed = true;
    },
  });
  expect(revealed).toBe(true);
  expect(time.clock.pendingOneShotCount()).toBe(0);
});

test('board symbols font sits ahead of system-ui and is warmed with a symbol sample at boot', async () => {
  const calls: { readonly font: string; readonly text?: string | undefined }[] =
    [];
  const stop = finishOpeningAfterFonts({
    fonts: {
      ready: Promise.resolve(document.fonts),
      load: (font, text) => {
        calls.push({ font, text });
        return Promise.resolve([]);
      },
    },
    timers: createHarnessClock().timers,
    finish: () => undefined,
  });
  await flush();
  stop?.();
  expect(
    calls.some(
      (call) => call.font.includes('Board Symbols') && call.text === '★'
    )
  ).toBe(true);
});
