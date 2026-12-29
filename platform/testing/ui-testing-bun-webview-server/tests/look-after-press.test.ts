import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createBrowserRequestHandler } from '@platform/ui-testing-bun-webview-server/browser-process-server';
import {
  lookAfterPress,
  PAGE_ANSWERS_MS,
} from '@platform/ui-testing-bun-webview-server/look-after-press';
import { remoteBrowserDriver } from '@platform/ui-testing-bun-webview-server/remote-browser-driver';
import {
  asError,
  fakeDriver,
  fakeNode,
  messageField,
  stillLayout,
} from './browser-driver.fixture';

const QUESTION_DRAWN_MS = 130;

async function pageAnswering(answer: 'a question' | 'nothing') {
  const time = createHarnessClock();
  let looks = 0;
  let asked = false;
  const node = {
    ...fakeNode(async () => {
      looks += 1;
      return asked;
    }),
    tap: async () => {
      time.timers.setTimeout(() => {
        asked = answer === 'a question';
      }, QUESTION_DRAWN_MS);
    },
  };
  const replies = new Map<unknown, (message: unknown) => void>();
  const handler = createBrowserRequestHandler(
    async () => ({
      driver: fakeDriver(() => node),
      layout: stillLayout,
      view: {},
      lookAfterPress: lookAfterPress(time.clock, time.timers),
      close: async () => {},
    }),
    (message) => {
      if (messageField(message, 'stage') === undefined)
        replies.get(messageField(message, 'id'))?.(message);
    }
  );
  await handler.handle({ id: 0, open: {} });
  let lastId = 0;
  const driver = remoteBrowserDriver((call) => {
    lastId += 1;
    const id = lastId;
    const reply = Promise.withResolvers<unknown>();
    replies.set(id, (message) => {
      const error = messageField(message, 'error');
      if (error === undefined) reply.resolve(messageField(message, 'value'));
      else reply.reject(asError(error));
    });
    void handler.handle({ id, call });
    return reply.promise;
  });
  async function pass(ms: number): Promise<void> {
    for (let gone = 0; gone < ms; gone += 1) {
      time.clock.advance(1);
      for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
    }
  }
  return { driver, pass, looks: () => looks };
}

// regression: browser-looked-before-the-page-answered
test('a question that Back brings up is seen, although the page draws it a moment after the press', async () => {
  const page = await pageAnswering('a question');
  await page.driver.get('nav-back').tap();
  const shown = page.driver.get('game-back-stay').isVisible();
  await page.pass(PAGE_ANSWERS_MS);
  expect(await shown).toBe(true);
});

test('what a press did not bring counts as missing only after the page had its time, and at once from then on', async () => {
  const page = await pageAnswering('nothing');
  const question = page.driver.get('game-back-stay');
  expect(await question.isVisible()).toBe(false);
  expect(page.looks()).toBe(1);

  await page.driver.get('nav-back').tap();
  let shown: boolean | undefined;
  void question.isVisible().then((seen) => {
    shown = seen;
  });
  await page.pass(PAGE_ANSWERS_MS - 1);
  expect(shown).toBeUndefined();
  await page.pass(PAGE_ANSWERS_MS);
  expect(shown).toBe(false);

  const looked = page.looks();
  expect(await question.isVisible()).toBe(false);
  expect(page.looks()).toBe(looked + 1);
});
