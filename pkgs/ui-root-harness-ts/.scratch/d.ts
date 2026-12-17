import { open, ids } from './lib';
for (const [rate, delay] of [[1,90],[4,90],[4,0]] as const) {
  const { browser, page } = await open(undefined, rate);
  await page.waitForTimeout(8000);
  await page.evaluate(() => {
    const w = window as any; w.__seen = []; let down: any;
    for (const t of ['pointerdown','mousedown','pointerup','mouseup','click','pointercancel']) document.addEventListener(t, (e) => { const el = e.target as Element; if (t==='pointerdown') down = el; w.__seen.push([t, el.tagName, el === down, el.isConnected, down?.isConnected]); }, true);
    w.__mut = 0; new MutationObserver((l) => { for (const m of l) for (const n of m.removedNodes) if (n instanceof Element && (n.matches('[data-testid="space-start"]') || n.querySelector('[data-testid="space-start"]'))) w.__seen.push(['removed', n.tagName, n.getAttribute('data-testid')]); }).observe(document, { childList: true, subtree: true });
  });
  await page.locator('[data-testid="space-start"]').click({ delay });
  await page.waitForTimeout(3000);
  console.log(rate, delay, await page.evaluate(() => JSON.stringify((window as any).__seen)), (await ids(page)).includes('space-active'));
  await browser.close();
}
process.exit(0);
