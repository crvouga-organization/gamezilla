import { open, ids } from './lib';
const S = process.argv[2]!;
const { browser, page } = await open(undefined, 4);
const tap = async (id: string, label = id) => {
  await page.evaluate(() => { (window as any).__ev = []; });
  try { const l = page.locator(`[data-testid="${id}"]`).first(); await l.scrollIntoViewIfNeeded({ timeout: 15000 }); const b = (await l.boundingBox())!; await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2, { delay: 90 }); }
  catch (e) { console.log('FAIL', id, await ids(page)); await page.screenshot({ path: `${S}/fail.png` }); throw e; }
  await page.waitForTimeout(1500);
  const ev = await page.evaluate(() => (window as any).__ev as any[]);
  console.log(label.padEnd(34), ev.map((e) => `${e.n}:${e.d}(${Math.round(e.p)})`).join(' ') || '<16');
};
const sq = (s: string) => `game-session-board-square-${s}`;
await page.waitForTimeout(13000);
await page.locator('[data-testid="space-start"]').click(); await page.waitForTimeout(5000);
await tap('game-menu-chess');
await tap('game-choice-vs-bot');
await page.waitForTimeout(3000);
for (const [a, b] of [['e2','e4'],['d2','d4'],['g1','f3'],['b1','c3']]) { await tap(sq(a!), a); await tap(sq(b!), b); await page.waitForTimeout(1500); }
await tap('space-flip-board'); await tap('play-bots-hint'); await tap('play-bots-resign-now');
console.log(await ids(page));
await tap('nav-back');
console.log(await ids(page));
await tap('nav-back');
for (const g of ['connect-four','battleship','quoridor','word-tiles','hearts','numberlink','sokoban','pong']) {
  await tap(`game-menu-${g}`);
  const c = await page.locator('[data-testid="game-choice-vs-bot"]').count();
  if (c) { await tap('game-choice-vs-bot', `${g} vs-bot`); await page.waitForTimeout(2500); }
  console.log(await ids(page).then(s => s.replace(/game-session-board-square-\S+/g,'').slice(0,900)));
  for (let i=0;i<3 && !(await page.locator(`[data-testid="game-menu-chess"]`).isVisible());i++) { await tap('nav-back'); }
}
await browser.close(); process.exit(0);
