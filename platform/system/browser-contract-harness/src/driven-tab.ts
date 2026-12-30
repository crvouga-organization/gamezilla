import type { JsonValue } from '@platform/test-runtime-shared/json';
import { assertJsonValue } from '@platform/test-runtime-shared/json';
import type { BrowserContext, CDPSession, Page } from '@playwright/test';
import type { ContractTab } from './contract';

export async function readyIn(page: Page): Promise<void> {
  await page.waitForFunction(
    () => globalThis.answerContract !== undefined,
    undefined,
    { polling: 50 }
  );
}

async function setWindow(
  inspector: CDPSession,
  windowState: 'minimized' | 'normal'
): Promise<void> {
  const { windowId } = await inspector.send('Browser.getWindowForTarget');
  await inspector.send('Browser.setWindowBounds', {
    windowId,
    bounds: { windowState },
  });
}

async function askPage(
  page: Page,
  step: string,
  args: readonly JsonValue[]
): Promise<JsonValue> {
  const answer: unknown = await page.evaluate(
    ([name, values]) => {
      const params: unknown = JSON.parse(values);
      if (!Array.isArray(params))
        throw new Error('Expected a list of contract arguments');
      return globalThis.answerContract?.(name, params);
    },
    [step, JSON.stringify(args)] as const
  );
  return assertJsonValue(answer ?? null);
}

export function tabOn(
  page: Page,
  url: string,
  context: BrowserContext
): ContractTab {
  const inspect = async (work: (inspector: CDPSession) => Promise<unknown>) => {
    const inspector = await context.newCDPSession(page);
    await work(inspector);
  };
  const setLife = (state: 'frozen' | 'active') =>
    inspect((inspector) =>
      inspector.send('Page.setWebLifecycleState', { state })
    );
  return {
    ask: (step, ...args) => askPage(page, step, args),
    reload: async () => {
      await page.reload();
      await readyIn(page);
    },
    leave: async () => void (await page.goto(`${url}elsewhere`)),
    comeBack: () =>
      page.evaluate(() => globalThis.history.back()).catch(() => undefined),
    close: () => page.close({ runBeforeUnload: false }),
    crash: () =>
      inspect(async (inspector) => {
        const crashed = page.waitForEvent('crash');
        void inspector.send('Page.crash').catch(() => undefined);
        await crashed;
      }),
    hide: () => inspect((inspector) => setWindow(inspector, 'minimized')),
    show: () => inspect((inspector) => setWindow(inspector, 'normal')),
    freeze: () => setLife('frozen'),
    thaw: () => setLife('active'),
  };
}
