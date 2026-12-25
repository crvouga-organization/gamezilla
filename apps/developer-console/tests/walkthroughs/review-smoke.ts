import { resolve } from 'node:path';
import { specKeyPath } from '@platform/conformance-server/spec-locations';
import type { Library, Manifest } from '@product/experience-harness/contracts';
import { inputs } from '@product/experience-harness/input-contracts';
import { browserPath } from '../../scripts/walkthroughs/environment';

const REPO_ROOT = resolve(import.meta.dir, '../../../..');
process.env['PLAYWRIGHT_BROWSERS_PATH'] = browserPath;
const { chromium, expect } = await import('@playwright/test');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
const origin = 'http://127.0.0.1:' + (process.argv[2] ?? '4318');
const screen = async (id: string) =>
  page.screenshot({ path: '.cache/review-' + id + '.png' });
async function pressNavigation(m: Manifest | undefined) {
  if (!m?.media.some((v) => v.inputs)) return;
  const response = await page.request.get(
    origin + '/media/' + m.run + '/inputs.json'
  );
  const { events } = inputs.parse(await response.json());
  const first = events.find((e) =>
    ['press', 'tap', 'wheel', 'key', 'focus'].includes(e.kind)
  );
  if (!first) throw Error('Missing input in introduction');
  const video = page.locator('video').first();
  const time = () => video.evaluate((v: HTMLVideoElement) => v.currentTime);
  const next = page.getByRole('button', { name: /Next input/ });
  const previous = page.getByRole('button', { name: /Previous input/ });
  await expect(previous).toBeDisabled();
  await next.click();
  await expect.poll(time).toBeCloseTo(first.at + 0.12, 2);
  await next.click();
  await expect.poll(time).toBeGreaterThan(first.at + 0.16);
  await previous.click();
  await expect.poll(time).toBeCloseTo(first.at + 0.12, 1);
  expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
}
try {
  const loaded = page.request.get(origin + '/library');
  await page.goto(origin);
  const library: Library = await (await loaded).json();
  const flagship = library.runs.filter((r) => r.scenario.id === 'full');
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
  await pressNavigation(flagship[0]);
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
  if (flagship.length === 1) {
    await expect(
      page.getByText('No second recording of this journey yet.')
    ).toBeVisible();
    await expect(page.locator('.wipe img')).toHaveCount(0);
  } else {
    await expect(page.locator('.wipe img')).toHaveCount(2);
  }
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
  const search = page.getByRole('textbox', { name: 'Search' });
  await search.fill('product/play/specs/game-session-privacy.feature');
  const row = page
    .locator('article')
    .filter({ hasText: 'product/play/specs/game-session-privacy.feature' });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('Recorded step · verified');
  await row.locator('summary').click();
  await expect(row.locator('code')).toContainText(
    'game-session-privacy.feature'
  );
  await row.getByRole('button', { name: /Review Withdraw the host/ }).click();
  await expect(video).toHaveAttribute('src', /game-withdrawal/);
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(1);
  for (const file of [
    'play/shared-victories',
    'matchmaking/changing-ranges',
    'billing/unreachable-payment-provider',
  ]) {
    await page.getByRole('radio', { name: 'Coverage' }).click();
    const source = specKeyPath(REPO_ROOT, `${file}.feature`);
    await search.fill(source);
    const target = page.locator('article').filter({ hasText: source });
    await expect(target).toHaveCount(1);
    await expect(target).toContainText('Recorded step · verified');
    const focus = library.coverage.find((c) => c.source === source)?.focus;
    const m = library.runs.find((r) => r.scenario.id === focus?.scenario);
    const step = m?.timeline.find((t) => t.id === focus?.step);
    const composite = m?.media.find((v) => v.actor === 'all');
    if (!step || !composite || !m)
      throw Error('Missing focused video for ' + source);
    await target.getByRole('button', { name: /Review / }).click();
    await expect(video).toHaveAttribute('src', new RegExp(m.scenario.id + '/'));
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeCloseTo(step.start + composite.offset, 1);
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState))
      .toBeGreaterThanOrEqual(2);
  }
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
