import { open, ids } from './lib';
const S = process.argv[2]!;
for (let n = 0; n < 3; n++) {
  const { browser, page } = await open(undefined, 4);
  await page.waitForTimeout(8000);
  await page.evaluate(() => { (window as any).__seen = []; for (const t of ['pointerdown','pointerup','click']) document.addEventListener(t, (e) => (window as any).__seen.push(t + ':' + ((e.target as Element).closest('[data-testid]')?.getAttribute('data-testid'))), true); (window as any).__ev = []; });
  await page.locator('[data-testid="space-start"]').click({ delay: 90 });
  await page.waitForTimeout(3000);
  console.log(await page.evaluate(() => JSON.stringify((window as any).__seen)), (await ids(page)).slice(0, 60), await page.evaluate(() => JSON.stringify((window as any).__ev.map((e:any)=>[e.n,e.d,e.t]))));
  await browser.close();
}
process.exit(0);
