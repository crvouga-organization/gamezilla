import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox'] });
const [, , base, out, ...games] = process.argv as string[];
async function film(game: string) {
  const ctx = await b.newContext({ viewport: { width: 1000, height: 800 } }); const p = await ctx.newPage(); p.setDefaultTimeout(9000);
  await p.goto(base!, { waitUntil: 'commit' }); await p.waitForTimeout(4000);
  await p.locator('[data-testid="spaces-games-tab"]:visible').click(); await p.waitForTimeout(1500);
  const c = await ctx.newCDPSession(p); const frames: { t: number; d: string }[] = [];
  c.on('Page.screencastFrame', (f: any) => { frames.push({ t: f.metadata.timestamp * 1000, d: f.data }); void c.send('Page.screencastFrameAck', { sessionId: f.sessionId }); });
  await c.send('Page.startScreencast', { format: 'jpeg', quality: 55, maxWidth: 500, maxHeight: 400 });
  await p.waitForTimeout(200); const t0 = Date.now();
  await p.locator(`[data-testid="browse-game-${game}"]:visible`).click(); await p.waitForTimeout(3500);
  const dir = `${out}/cast-${game}`; mkdirSync(dir, { recursive: true });
  const kept = frames.filter((f, i) => f.t >= t0 - 50 && f.d !== frames[i - 1]?.d);
  kept.forEach((f, i) => writeFileSync(`${dir}/${String(i).padStart(3, '0')}.jpg`, Buffer.from(f.d, 'base64')));
  console.log(game, kept.map((f) => Math.round(f.t - t0)).join(' ')); await ctx.close();
}
await Promise.all(games.map(film)); await b.close();
