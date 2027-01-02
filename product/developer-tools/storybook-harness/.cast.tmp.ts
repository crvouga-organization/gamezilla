import { chromium } from '@playwright/test';
const [, , base] = process.argv as string[];
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox'] });
const all: Record<string, number[]> = {};
for (let n = 0; n < 6; n++) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const p = await ctx.newPage(); p.setDefaultTimeout(15000);
  await ctx.addInitScript(() => { (window as any).__f = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) (window as any).__f.push(e.duration); }).observe({ type: 'long-animation-frame', buffered: true }); });
  const id = (x: string) => p.locator(`[data-testid="${x}"]:visible`).first();
  await p.goto(base!, { waitUntil: 'commit' }); await p.waitForTimeout(4500);
  const cdp = await ctx.newCDPSession(p); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const at = async (s: string, f: () => Promise<unknown>) => { try { await p.evaluate(() => { (window as any).__f = []; }); await f(); await p.waitForTimeout(4000); const m = await p.evaluate(() => Math.max(0, ...(window as any).__f)); (all[s] ??= []).push(Math.round(m)); } catch (e) { console.log('LONG missed', s, String(e).slice(0, 100)); } };
  await at('space', () => id('space-start').click());
  await at('chess', () => id('game-menu-chess').click());
  await at('reload', () => p.reload({ waitUntil: 'commit' }));
  await ctx.close();
}
for (const [k, v] of Object.entries(all)) { const s = [...v].sort((x, y) => x - y); console.log('LONG', k, 'median', s[s.length >> 1], 'all', v.join(' ')); }
await b.close();
