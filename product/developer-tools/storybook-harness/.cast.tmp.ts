import { chromium } from '@playwright/test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox'] });
const [, , base, out] = process.argv as string[];
async function film(name: string, pre: string | null, ids: string[]) {
  const ctx = await b.newContext({ viewport: { width: 1000, height: 800 } }); const p = await ctx.newPage(); p.setDefaultTimeout(9000);
  p.on('pageerror', (e) => console.log(name, 'ERR', e.message.slice(0, 200)));
  await p.goto(base!, { waitUntil: 'commit' }); await p.waitForTimeout(4000);
  if (pre) { await p.locator(`[data-testid="${pre}"]:visible`).click(); await p.waitForTimeout(1500); }
  const c = await ctx.newCDPSession(p); const frames: { t: number; d: string }[] = [];
  c.on('Page.screencastFrame', (f: any) => { frames.push({ t: f.metadata.timestamp * 1000, d: f.data }); void c.send('Page.screencastFrameAck', { sessionId: f.sessionId }); });
  await c.send('Page.startScreencast', { format: 'jpeg', quality: 60, maxWidth: 500, maxHeight: 400 }); await p.waitForTimeout(200);
  for (const [x, id] of ids.entries()) { const n = `${name}-${x}-${id}`; const t0 = Date.now(); await p.locator(`[data-testid="${id}"]:visible`).first().click(); await p.waitForTimeout(4000);
    const dir = `${out}/${n}`; rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
    const k = frames.filter((f, i) => f.t >= t0 - 30 && f.d !== frames[i - 1]?.d); frames.length = 0;
    k.forEach((f, i) => writeFileSync(`${dir}/${String(i).padStart(3, '0')}.jpg`, Buffer.from(f.d, 'base64')));
    console.log(n, k.map((f) => Math.round(f.t - t0)).join(' ')); }
  await ctx.close();
}
const r = await Promise.allSettled([film('p', null, ['tab-profile']), film('chess', 'spaces-games-tab', ['browse-game-chess']), film('nl', 'spaces-games-tab', ['browse-game-numberlink'])]);
for (const x of r) if (x.status === 'rejected') console.log('FAILED', String(x.reason).slice(0, 300));
await b.close();
