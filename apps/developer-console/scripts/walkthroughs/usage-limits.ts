import { openGlobalMenu } from '@product/test-world-harness/driver-gestures';
import { openSignInOptions } from '@product/app-shell-harness/anonymous-gestures';
import { stopActiveSpace } from '@product/app-shell-harness/journey-gestures';
import {
  expectPuzzlePlayable,
  startChessPuzzle,
} from '@product/app-shell-harness/space-gestures';
import { Handles as H } from '@product/test-ids-shared/handles';
import type { Director, Plan } from '@product/walkthrough-harness/director';
import { journey, spaceRoutes } from '@product/experience-harness/catalog';
import { expect } from '@playwright/test';
import { grantAccess, selectAccount } from './actions/account-actions';
import { host } from './actions/play';
import { hosting } from './actions/variants';

const TIGHT_USAGE_LIMITS = JSON.stringify({
  matchedGames: { guest: 0, free: 0, paid: null },
  onlineGames: { guest: 0, free: 0, paid: null },
  puzzlesPlayed: { guest: 1, free: 0, paid: null },
  ratedPuzzles: { guest: 1, free: 0, paid: null },
  puzzleHints: { guest: 0, free: 0, paid: null },
  hostedSpaces: { guest: 1, free: 1, paid: null },
});

async function openUsageFromMenu(d: Director): Promise<void> {
  const a = d.actor('A');
  await openGlobalMenu(a.ui, H.globalMenuSettings, 20000);
  const item = a.page.getByRole('menuitem', { name: 'Usage' });
  await expect(item).toBeVisible({ timeout: 20000 });
  await item.click();
}

async function hitHintLimit(d: Director): Promise<void> {
  await hosting(d, 'A');
  const a = d.actor('A');
  await d.step(
    ['hint-limit', 'Puzzle hints', 'A'],
    'Open a chess puzzle and ask for a hint with zero daily hints remaining',
    'The puzzle hint limit modal appears with a link to Usage',
    async () => {
      await startChessPuzzle(a.ui);
      await expectPuzzlePlayable(a.ui);
      await a.see(H.chessPuzzleActionHint);
      await a.hit(H.chessPuzzleActionHint);
      await a.attribute('puzzle-assistant', 'data-observation', 'idea');
      await a.hit(H.chessPuzzleActionHint);
      await a.see('puzzle-hint-limit', "You've used today's hints");
      await a.see('puzzle-hint-limit-action', 'View usage & recharge');
    }
  );
}

async function signInAsFree(d: Director): Promise<void> {
  const a = d.actor('A');
  await d.step(
    ['sign-in', 'Accounts', 'A'],
    'Dismiss the hint alert and sign in to a free account',
    'The free account is active and hosts a fresh space',
    async () => {
      await a.hit('puzzle-hint-limit-dismiss');
      await stopActiveSpace(a.ui);
      await a.hit('space-back-to-spaces');
      await a.see(H.spaceStart);
      await openSignInOptions(a.ui);
      await selectAccount(a, H.authMethodGoogle, a.email);
      await grantAccess(a);
      await a.see(H.accountSignOut);
      await a.goto('/');
      await a.see(H.spaceStart);
      await host(a);
    }
  );
}

async function hitPuzzleLimit(d: Director): Promise<void> {
  const a = d.actor('A');
  await d.step(
    ['puzzle-limit', 'Puzzles played', 'A'],
    'Try to start a chess puzzle past the daily puzzles-played limit',
    'The puzzle limit alert appears with a link to Usage',
    async () => {
      await a.hit(H.gameMenu('chess'), H.gameChoice('puzzle'));
      await a.see(H.chessPuzzleSetup);
      await a.hit(H.chessPuzzleStart);
      await a.see(H.chessPuzzleLimit, "You've reached today's puzzle limit");
      await a.see('chess-puzzle-limit-action', 'View usage & recharge');
    }
  );
}

async function hitMatchedLimit(d: Director): Promise<void> {
  const a = d.actor('A');
  await d.step(
    ['matched-limit', 'Matchmaking', 'A'],
    'Dismiss the puzzle limit modal, open Matchmaking, and try to find an opponent past the daily matched-games limit',
    'The matchmaking limit modal appears with a link to Usage',
    async () => {
      await a.hit('chess-puzzle-limit-dismiss');
      await a.hit(H.navBack);
      await a.hit(H.gameChoice('multiplayer'));
      await a.see('multiplayer-find');
      await a.hit('multiplayer-find');
      await a.see(
        'multiplayer-command-denial',
        "You've used today's free games"
      );
      await a.see('multiplayer-command-denial-action', 'View usage & recharge');
    }
  );
}

async function hitHostingLimit(d: Director): Promise<void> {
  const a = d.actor('A');
  await d.step(
    ['hosting-limit', 'Hosting', 'A'],
    'Dismiss the matchmaking limit modal, return to the lobby, and try to start a second space',
    'The hosting limit modal appears offering Plus',
    async () => {
      await a.hit('multiplayer-command-denial-dismiss');
      await a.hit(H.spaceClose);
      await a.see(H.spaceStart);
      await a.hit(H.spaceStart);
      await a.see(H.spacesHostingLimit, 'Get Plus to host more spaces');
    }
  );
}

async function verifyUsageOverview(d: Director): Promise<void> {
  const a = d.actor('A');
  await d.step(
    ['usage-overview', 'Usage', 'A'],
    'Open Usage from the global account menu to inspect all daily limits',
    'All six daily limits appear exhausted alongside See Plus plans',
    async () => {
      await a.hit(H.spacesHostingLimit + '-dismiss');
      await openUsageFromMenu(d);
      await expect(
        a.page.getByRole('heading', { name: 'Usage', exact: true })
      ).toBeVisible({ timeout: 20000 });
      await a.see('usage-matched-games', '0 / 0');
      await a.see('usage-online-games', '0 / 0');
      await a.see('usage-puzzles-played', '0 / 0');
      await a.see('usage-rated-puzzles', '0 / 0');
      await a.see('usage-puzzle-hints', '0 / 0');
      await a.see('usage-hosted-spaces', '1 / 1');
      await a.see('usage-see-plans', 'See Plus plans');
    }
  );
}

async function exerciseUsageLimits(d: Director): Promise<void> {
  await hitHintLimit(d);
  await signInAsFree(d);
  await hitPuzzleLimit(d);
  await hitMatchedLimit(d);
  await hitHostingLimit(d);
  await verifyUsageOverview(d);
}

export const usageLimitsPlans: Plan[] = [
  {
    spec: journey({
      id: 'usage-limits',
      title: 'Hit every live usage limit alert and inspect Usage',
      description:
        'Trigger live permission denial alerts for puzzle hints, puzzles played, matched games, and hosted spaces under a tight USAGE_LIMITS_JSON policy, then verify all six limits on Usage.',
      features: ['account', 'billing', 'games', 'puzzles', 'spaces', 'chess'],
      roles: ['Player'],
      routes: [...spaceRoutes, '/more/account', '/sso-callback', '/more/usage'],
      states: [
        'hint-limit',
        'puzzle-limit',
        'matched-limit',
        'hosting-limit',
        'usage-overview',
      ],
      sources: ['billing/free-trial', 'games/puzzle-refusals'],
    }),
    env: { USAGE_LIMITS_JSON: TIGHT_USAGE_LIMITS },
    perform: exerciseUsageLimits,
  },
];
