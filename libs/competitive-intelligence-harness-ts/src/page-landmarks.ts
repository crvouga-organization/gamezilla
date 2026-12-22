import { normalizeLandmarks } from '@libs/competitive-intelligence-shared-ts/capture-signature';
import type { Manifest } from '@libs/competitive-intelligence-shared-ts/exploration-manifest';
import type { Page } from '@playwright/test';

const PERSONAL_LINK = /\/(?:@|u|user|users|player|players|member|profile)\//;

export async function readLandmarks(
  page: Page,
  manifest: Pick<Manifest, 'mask' | 'volatile'>
): Promise<string[]> {
  const masked = await Promise.all(
    manifest.mask.map((selector) => page.locator(selector).elementHandles())
  );
  const found = await page.evaluate((personal) => {
    const selector =
      'h1,h2,h3,button,[role=button],[role=tab],[role=heading],nav a,header a,label,summary';
    return [...document.querySelectorAll(selector)]
      .filter((element) => element.getClientRects().length > 0)
      .filter((element) =>
        personal.every(
          (mask) => !mask.contains(element) && !element.contains(mask)
        )
      )
      .slice(0, 400)
      .map((element) => ({
        href: element.getAttribute('href') ?? '',
        kind: element.tagName.toLowerCase(),
        text: element.getAttribute('aria-label') ?? element.textContent ?? '',
      }));
  }, masked.flat());
  return normalizeLandmarks(
    found
      .filter((entry) => !PERSONAL_LINK.test(entry.href))
      .map((entry) =>
        /^h[1-3]$/.test(entry.kind) ? `heading: ${entry.text}` : entry.text
      ),
    manifest.volatile
  );
}
