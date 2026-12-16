import { test } from '../../storybook/browser-test';

test('zz probe', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/iframe.html?id=screens-games-light-cycles-stage--round-over&viewMode=story&globals=');
  await page.waitForTimeout(12000);
  console.log(await page.evaluate(() => [...document.querySelectorAll('g[data-rider]')].map((g) => `${g.getAttribute('data-testid')} ${g.getAttribute('data-x')},${g.getAttribute('data-y')} alive=${g.getAttribute('data-alive')} role=${g.getAttribute('role')} display=${g.getAttribute('display')}`).join('\n')));
});
