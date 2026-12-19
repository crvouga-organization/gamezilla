// @io-wall-ok clock timers
import type { Page } from '@playwright/test';
export const elapsed = () => performance.now();
export const pause = (ms: number) => Bun.sleep(ms);
export const calendar = () => new Date().toISOString();
export async function slate(page: Page, colour: 'magenta' | 'cyan') {
  await page.goto('about:blank');
  await page.addStyleTag({ content: 'html{background:' + colour + '}' });
  return page
    .evaluate(async () => {
      await new Promise(requestAnimationFrame);
      const at = performance.timeOrigin + performance.now();
      await new Promise(requestAnimationFrame);
      return at;
    })
    .then((at) => at - performance.timeOrigin);
}
