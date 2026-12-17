import { chromium, type Page } from '@playwright/test';
import { executablePath } from '../storybook/renderer';
import { startPerfDistServer } from '../scripts/perf/dist-server';
export async function open(vp = { width: 390, height: 844 }, rate = 4) {
  const server = await startPerfDistServer(process.env.DIST ?? '../../apps/product-ts/dist');
  const url = (server as any).url ?? (server as any).origin;
  const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: vp, serviceWorkers: 'block', hasTouch: false });
  const page = await context.newPage();
  await page.addInitScript(`
    window.__ev=[]; new PerformanceObserver(l=>{for(const e of l.getEntries()) if(['click','pointerdown','pointerup','keydown'].includes(e.name)) window.__ev.push({n:e.name,d:e.duration,p:e.processingEnd-e.processingStart,i:e.processingStart-e.startTime,t:(e.target&&(e.target.getAttribute('data-testid')||e.target.textContent?.slice(0,30)))||''})}).observe({type:'event',durationThreshold:16});
  `);
  const cdp = await context.newCDPSession(page);
  await page.goto(url);
  if (rate > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  return { server, browser, page, cdp, url };
}
export async function ids(page: Page) {
  return page.evaluate(() => [...document.querySelectorAll('[data-testid]')].filter((e) => (e as HTMLElement).offsetParent !== null).map((e) => e.getAttribute('data-testid')).join(' '));
}
