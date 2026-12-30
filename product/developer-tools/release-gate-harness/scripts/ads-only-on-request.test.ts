import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import {
  listFiles,
  REPO_ROOT,
} from '@platform/workspace-cli-harness/lint-package-inputs';
import { sourceOwner } from '@platform/workspace-cli-harness/workspace-model';

type Source = { readonly path: string; readonly text: string };

const AD_INTEGRATION =
  /adsbygoogle|pagead2\.|googletag|googlesyndication\.com|doubleclick\.net|\badBreak\b|\bAdMob\b|@capacitor-community\/admob|\/rewards\/|\b(?:useRewardProvider|useRewardRequests|onWatchAd|showConsentForm|requestConsentInfo)\b|\b(?:show|prepare)(?:Banner|Interstitial|Reward\w*)\b/;

const SHIPPED = /^(?:src\/.+|index)\.(?:tsx?|html)$/;
const NOT_SHIPPED = /\.(?:stories|example|test)\.tsx?$/;

function isShipped(path: string): boolean {
  const owner = sourceOwner(path);
  return (
    owner !== undefined &&
    SHIPPED.test(path.slice(owner.dir.length + 1)) &&
    !NOT_SHIPPED.test(path)
  );
}

function shippedSources(): readonly Source[] {
  return present(listFiles(['--', '.']), 'tracked files')
    .filter(isShipped)
    .map((path) => ({
      path,
      text: readFileSync(join(REPO_ROOT, path), 'utf8'),
    }));
}

test('shipped code and mobile dependencies contain no ad player, consent prompt or reward request', () => {
  const sources = shippedSources();
  expect(sources.length).toBeGreaterThan(1_000);
  for (const path of [
    'apps/client/package.json',
    'platform/device/device-capacitor-client/package.json',
  ]) {
    expect(readFileSync(join(REPO_ROOT, path), 'utf8')).not.toMatch(
      AD_INTEGRATION
    );
  }
  expect(
    sources
      .filter(({ text }) => AD_INTEGRATION.test(text))
      .map(({ path }) => path)
  ).toEqual([]);
});

test.each([
  'adBreak({ type: "next" })',
  'AdMob.showBanner()',
  'import { AdMob } from "@capacitor-community/admob"',
  'useRewardProvider()?.play(a, b)',
  'useRewardRequests().play(offer)',
  "fetch('/api/rewards/start')",
  'requestConsentInfo()',
])('detects ad integration in %s', (text) => {
  expect(text).toMatch(AD_INTEGRATION);
});
