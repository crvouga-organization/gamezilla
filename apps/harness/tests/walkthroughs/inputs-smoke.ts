import { watchInputs } from '@product/walkthrough-harness/inputs';
import {
  type InputMark,
  inputs,
} from '@platform/experience-harness/input-contracts';
import { browserPath } from '../../scripts/walkthroughs/environment';

process.env['PLAYWRIGHT_BROWSERS_PATH'] = browserPath;
const { chromium, expect } = await import('@playwright/test');
async function checkInputs() {
  const browser = await chromium.launch();
  const page = await browser.newPage({
    hasTouch: true,
    viewport: { width: 640, height: 480 },
  });
  const events: InputMark[] = [];
  let at: number | undefined;
  try {
    await watchInputs(page, () => at, 'C', events);
    await page.goto(
      'data:text/html,<input type="password"><button>go</button>'
    );
    await page.mouse.click(110, 160);
    await page.evaluate(() =>
      document.body.dispatchEvent(new PointerEvent('pointerdown'))
    );
    await page.evaluate(() => document.title);
    expect(events).toEqual([]);
    at = 1;
    await page.evaluate(() =>
      document.body.dispatchEvent(new PointerEvent('pointerdown'))
    );
    await page.mouse.move(70, 80);
    await page.mouse.down();
    await page.mouse.move(125, 180, { steps: 4 });
    await page.mouse.up();
    await page.mouse.wheel(0, 40);
    await page.locator('input').fill('never-record-this');
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => events.some((e) => e.kind === 'wheel')).toBe(true);
    await page.reload();
    await page.setViewportSize({ width: 400, height: 740 });
    at = 2;
    await page.touchscreen.tap(120, 235);
    await expect.poll(() => events.some((e) => e.kind === 'tap')).toBe(true);
    const parsed = inputs.parse({ schema: 1, events });
    expect(JSON.stringify(parsed)).not.toMatch(
      /never-record-this|ArrowLeft|password/
    );
    expect(events.filter((e) => e.kind === 'press')).toMatchObject([
      { actor: 'C', x: 70, y: 80, at: 1 },
    ]);
    expect(events.find((e) => e.kind === 'drag')).toBeDefined();
    expect(events.find((e) => e.kind === 'focus')?.w).toBeGreaterThan(0);
    expect(events.find((e) => e.kind === 'tap')).toMatchObject({
      actor: 'C',
      at: 2,
      x: 120,
      y: 235,
      width: 400,
      height: 740,
    });
  } finally {
    await browser.close();
  }
}
await checkInputs();
