import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  listFiles,
  REPO_ROOT,
} from '@libs/tools-harness-ts/lint-package-inputs';
import { sourceOwner } from '@libs/tools-harness-ts/workspace-model';
import { present } from '@pkgs/assert-root-shared-ts/present';

type Source = { readonly path: string; readonly text: string };

const PLAYERS: ReadonlySet<string> = new Set([
  'pkgs/device-capacitor-client-ts/src/wall-rewards.ts',
  'pkgs/device-client-ts/src/wall-h5-reward.ts',
  'pkgs/device-client-ts/src/wall-web-device.ts',
]);
const ASKS = 'libs/permissions-client-ts/src/reward-transport.ts';
const DEFINES_PLAYER = 'pkgs/device-client-ts/src/solid.tsx';
const OFFERS = 'libs/permissions-client-ts/src/usage-screen.tsx';

const SHOWS_AD =
  /adsbygoogle|pagead2\.|googletag|\badBreak\b|@capacitor-community\/admob|\b(?:show|prepare)(?:Banner|Interstitial|Reward\w*)\b/;
const INTERRUPTS =
  /\b(?:show|prepare)(?:Banner|Interstitial|RewardInterstitial)\w*\b|\btype:\s*['"](?:preroll|start|pause|next|browse)['"]/;
const HOLDS_PLAYER = /\buseRewardProvider\b/;
const HOLDS_REQUESTS = /\buseRewardRequests\b/;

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

type Rule = {
  readonly breaks: (source: Source) => boolean;
  readonly says: string;
};

const RULES: readonly Rule[] = [
  {
    breaks: ({ path, text }) => SHOWS_AD.test(text) && !PLAYERS.has(path),
    says: 'can show an ad outside the reward players',
  },
  {
    breaks: ({ path, text }) => PLAYERS.has(path) && INTERRUPTS.test(text),
    says: 'uses an ad format that interrupts',
  },
  {
    breaks: ({ path, text }) =>
      HOLDS_PLAYER.test(text) && path !== ASKS && path !== DEFINES_PLAYER,
    says: 'can start an ad without the reward request',
  },
  {
    breaks: ({ path, text }) =>
      HOLDS_REQUESTS.test(text) && path !== ASKS && path !== OFFERS,
    says: 'can start an ad outside the Usage screen',
  },
];

function unaskedAds(sources: readonly Source[]): readonly string[] {
  return sources.flatMap((source) =>
    RULES.filter((rule) => rule.breaks(source)).map(
      (rule) => `${source.path}: ${rule.says}`
    )
  );
}

test('no shipped source can show an ad that a person did not ask for', () => {
  const sources = shippedSources();
  expect(sources.length).toBeGreaterThan(1_000);
  for (const path of [...PLAYERS, ASKS, OFFERS])
    expect(sources.map((source) => source.path)).toContain(path);
  expect(unaskedAds(sources)).toEqual([]);
});

test('the one offer to watch an ad starts it from a press and nowhere else', () => {
  const offers = readFileSync(join(REPO_ROOT, OFFERS), 'utf8');
  expect(offers.match(/\bplay\(/g)).toHaveLength(1);
  const pressed = offers.slice(offers.indexOf('const onWatchAd ='));
  expect(pressed.slice(0, pressed.indexOf('\n  };'))).toContain('play(');
  const users = shippedSources().filter(({ text }) =>
    /\bonWatchAd\b/.test(text)
  );
  expect(users.map(({ path }) => path).sort()).toEqual([
    'libs/permissions-client-ts/src/usage-screen-view.tsx',
    OFFERS,
  ]);
});

test.each([
  ['libs/game-session-client-ts/src/end.tsx', 'adBreak({ type: "next" })'],
  ['libs/spaces-client-ts/src/home.tsx', 'AdMob.showBanner()'],
  ['pkgs/device-client-ts/src/wall-h5-reward.ts', "place({ type: 'preroll' })"],
  ['libs/game-menu-client-ts/src/menu.tsx', 'useRewardProvider()?.play(a, b)'],
  ['libs/game-menu-client-ts/src/menu.tsx', 'useRewardRequests().play(offer)'],
])('an ad added in %s is caught', (path, text) => {
  expect(unaskedAds([{ path, text }])).toHaveLength(1);
});
