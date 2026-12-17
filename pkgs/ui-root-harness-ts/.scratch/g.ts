import { open, ids } from './lib';
const games = ['connect-four','battleship','quoridor','word-tiles','hearts','numberlink','sokoban','chess'];
for (const g of games) {
  const { browser, page } = await open(undefined, 4);
  try {
    await page.locator('[data-testid="space-start"]').click(); await page.waitForTimeout(5000);
    const tap = async (id: string, label = id) => {
      const l = page.locator(`[data-testid="${id}"]`).first(); await l.scrollIntoViewIfNeeded({ timeout: 8000 }); const b = (await l.boundingBox())!;
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.waitForTimeout(600);
      await page.evaluate(() => { (window as any).__ev = []; });
      await page.mouse.down(); await page.waitForTimeout(90); await page.mouse.up(); await page.waitForTimeout(1500);
      console.log(g, label.padEnd(30), await page.evaluate(() => (window as any).__ev.map((e: any) => `${e.n}:${e.d}(${Math.round(e.p)})`).join(' ')));
    };
    await tap(`game-menu-${g}`);
    const choice = (await page.locator('[data-testid="game-choice-vs-bot"]').count()) ? 'game-choice-vs-bot' : 'game-choice-puzzle';
    await tap(choice);
    await page.waitForTimeout(3000);
    console.log((await ids(page)).replace(/.*game-session-unrated|.*space-stop/, '').replace(/(\S+?-square-)\S+( \1\S+)+/g, '$1*').slice(0, 1200));
    await page.screenshot({ path: `${process.argv[2]}/g-${g}.png` });
  } catch (e) { console.log(g, 'ERR', String(e).slice(0, 200), (await ids(page)).slice(-600)); }
  await browser.close();
}
process.exit(0);
