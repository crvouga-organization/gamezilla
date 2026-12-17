import { open } from './lib';
for (const rate of [1, 4]) {
const { browser, page, cdp } = await open(undefined, rate);
await page.locator('[data-testid="space-start"]').click(); await page.waitForTimeout(rate*1500);
const tap = async (id: string, delay = 90) => { const l = page.locator(`[data-testid="${id}"]`).first(); await l.scrollIntoViewIfNeeded(); const b = (await l.boundingBox())!; await page.mouse.move(b.x+b.width/2, b.y+b.height/2); await page.waitForTimeout(800); await page.evaluate(() => { (window as any).__ev = []; }); await page.mouse.down(); await page.waitForTimeout(delay); await page.mouse.up(); await page.waitForTimeout(1500); console.log(rate, id, delay, await page.evaluate(() => (window as any).__ev.map((e: any) => `${e.n}:${e.d}(${Math.round(e.p)})`).join(' '))); };
await tap('game-menu-chess'); await tap('game-choice-vs-bot'); await page.waitForTimeout(3000);
await tap('space-flip-board', 90); await tap('space-flip-board', 400); await tap('play-bots-hint', 400); await tap('space-members-button', 400);
await browser.close();
}
process.exit(0);
