import { chromium } from '@playwright/test';
import { executablePath } from '../storybook/renderer';
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
for (const [name, css] of [['static', 'button{appearance:none;border:0;outline:0}'], ['active', 'button{appearance:none;border:0}button:active{background:red}']] as const) {
  const page = await browser.newPage();
  await page.setContent(`<style>${css}</style><button id=b>hi</button>`);
  await page.evaluate(() => { const w = window as any; w.__ev = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) w.__ev.push([e.name, e.duration]); }).observe({ type: 'event', durationThreshold: 16 } as any); });
  const b = (await page.locator('#b').boundingBox())!;
  await page.mouse.move(b.x + 5, b.y + 5); await page.waitForTimeout(500);
  await page.mouse.down(); await page.waitForTimeout(300); await page.mouse.up(); await page.waitForTimeout(500);
  console.log(name, await page.evaluate(() => JSON.stringify((window as any).__ev.filter((e: any) => /pointer|click/.test(e[0])))));
  await page.close();
}
await browser.close(); process.exit(0);
