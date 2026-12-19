import { browserPath } from '../src/environment';

process.env['PLAYWRIGHT_BROWSERS_PATH'] = browserPath;
const { chromium, expect } = await import('@playwright/test');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
const origin = 'http://127.0.0.1:' + (process.argv[2] ?? '4318');
const screen = async (id: string) =>
  page.screenshot({ path: '.cache/review-' + id + '.png' });
try {
  await page.goto(origin);
  const button = page.getByRole('button', {
    name: 'Review From strangers to rivals',
  });
  await expect(button).toBeVisible({ timeout: 12000 });
  await page.evaluate(() => document.fonts.ready);
  await screen('library');
  await page.getByRole('textbox', { name: 'Search' }).fill('strangers');
  await expect(page.locator('.tile')).toHaveCount(1);
  await button.click();
  const video = page.locator('video').first();
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState))
    .toBeGreaterThanOrEqual(2);
  await page
    .locator('aside button')
    .filter({ hasText: 'Grant access' })
    .click();
  const first = await video.evaluate((v: HTMLVideoElement) => v.currentTime);
  expect(first).toBeGreaterThan(1);
  await page.getByRole('radio', { name: 'Alice' }).click();
  await expect(video).toHaveAttribute('src', /A\.webm$/);
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState))
    .toBeGreaterThanOrEqual(2);
  expect(
    await video.evaluate((v: HTMLVideoElement) => v.currentTime)
  ).toBeGreaterThanOrEqual(first - 0.1);
  await screen('player');
  await page.getByRole('radio', { name: 'Composite' }).click();
  await expect(video).toHaveAttribute('src', /composite.mp4$/);
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeCloseTo(first, 1);
  await page.getByRole('combobox', { name: 'Speed' }).selectOption('2');
  expect(await video.evaluate((v: HTMLVideoElement) => v.playbackRate)).toBe(2);
  await video.evaluate((v: HTMLVideoElement) => v.play());
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(first + 0.15);
  await video.evaluate((v: HTMLVideoElement) => v.pause());
  await page.getByRole('button', { name: 'Next ]' }).click();
  expect(
    await video.evaluate((v: HTMLVideoElement) => v.currentTime)
  ).toBeGreaterThan(first);
  await expect(
    page.getByRole('textbox', { name: 'Observation' })
  ).toBeVisible();
  await expect(page.locator('.wipe img')).toHaveCount(2);
  await page.getByRole('radio', { name: 'States' }).click();
  await page
    .getByRole('combobox', { name: 'state', exact: true })
    .selectOption('pending');
  await expect(page.locator('.still').first()).toBeVisible();
  await page.locator('.still').first().click();
  await expect(video).toHaveAttribute('src', /\.webm$/);
  await page.getByRole('radio', { name: 'Coverage' }).click();
  await page.getByRole('textbox', { name: 'Search' }).fill('host-migration');
  await expect(page.locator('article')).toHaveCount(1);
  await page.getByRole('radio', { name: 'Library' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await screen('mobile');
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth)
  ).toBeLessThanOrEqual(390);
  await button.click();
  await screen('mobile-player');
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth)
  ).toBeLessThanOrEqual(390);
  await page.goto(origin + '/#watch?scenario=full&actor=B&step=match');
  await expect(video).toHaveAttribute('src', /B\.webm$/);
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(first);
  await page.getByRole('button', { name: 'Back to results' }).click();
  await expect(button).toBeVisible();
  expect(errors).toEqual([]);
  process.stdout.write('Review smoke checks passed\n');
} finally {
  await browser.close();
}
