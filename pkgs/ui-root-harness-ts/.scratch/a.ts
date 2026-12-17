import { open, ids } from './lib';
const { browser, page, server } = await open(undefined, 1);
await page.waitForTimeout(6000);
console.log(page.url(), await ids(page));
await page.screenshot({ path: process.argv[2]! });
await browser.close(); process.exit(0);
