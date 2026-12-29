import { expect } from '@playwright/test';
import {
  expectPuzzlePlayable,
  startChessPuzzle,
} from '@product/app-shell-harness/space-gestures';
import { journey, spaceRoutes } from '@product/experience-harness/catalog';
import { Handles as H } from '@product/test-ids-shared/handles';
import { openGlobalMenu } from '@product/test-world-harness/driver-gestures';
import type { Director, Plan } from '@product/walkthrough-harness/director';
import { ideaHint, pieceHint } from './actions/annotations';
import { hosting } from './actions/variants';

export async function verifyFreePlay(
  d: Director,
  state: string
): Promise<void> {
  const a = d.actor('A');
  await d.step(
    [state, 'Usage', 'A'],
    'Open Usage from the account menu',
    'Games, puzzles, hints and hosting are unlimited without ads or upgrade prompts',
    async () => {
      await openGlobalMenu(a.ui, H.globalMenuSettings, 20000);
      await a.page.getByRole('menuitem', { name: 'Usage' }).click();
      await expect(
        a.page.getByRole('heading', { name: 'Usage', exact: true })
      ).toBeVisible({ timeout: 20000 });
      for (const row of [
        'matched-games',
        'online-games',
        'puzzles-played',
        'rated-puzzles',
        'puzzle-hints',
        'hosted-spaces',
      ]) {
        await a.see('usage-' + row, 'Unlimited');
      }
      await a.absent('usage-watch-ad');
      await a.absent('usage-see-plans');
      await expect(a.page.getByText(/midnight UTC/i)).toHaveCount(0);
    }
  );
}

async function guestPlay(d: Director): Promise<void> {
  await hosting(d, 'A');
  const a = d.actor('A');
  await d.step(
    ['hints', 'Puzzle hints', 'A'],
    'Open a chess puzzle as a guest and ask for two hints',
    'The first hint gives an idea and the next identifies a piece',
    async () => {
      await startChessPuzzle(a.ui);
      await expectPuzzlePlayable(a.ui);
      await ideaHint(a);
      await pieceHint(a);
      await a.absent('puzzle-hint-limit');
      await a.goto('/');
    }
  );
  await verifyFreePlay(d, 'usage-overview');
}

export const usageLimitsPlans: Plan[] = [
  {
    spec: journey({
      id: 'usage-limits',
      title: 'Guests can play without limits',
      description:
        'Host a space, ask for puzzle hints and check that all six usage rows show unlimited access.',
      features: ['account', 'games', 'puzzles', 'spaces', 'chess'],
      roles: ['Guest'],
      routes: [...spaceRoutes, '/more/usage'],
      states: ['hints', 'usage-overview'],
      sources: ['play/puzzle-guest-play', 'chess/puzzle-assistant'],
    }),
    perform: guestPlay,
  },

  {
    spec: journey({
      id: 'configured-puzzle-limit',
      title: 'A configured puzzle limit explains how to check usage',
      description:
        'Set a guest puzzle limit on the isolated test server and check the guidance on a refused start.',
      features: ['account', 'games', 'puzzles', 'spaces', 'chess'],
      roles: ['Guest'],
      routes: [...spaceRoutes, '/more/usage'],
      states: ['puzzle-limit', 'usage'],
      sources: ['play/puzzle-limit-upgrade', 'play/puzzle-quota'],
    }),
    env: {
      USAGE_LIMITS_JSON: JSON.stringify({
        puzzlesPlayed: { guest: 0, free: null, paid: null },
        ratedPuzzles: { guest: 0, free: null, paid: null },
      }),
    },
    async perform(d) {
      await hosting(d, 'A');
      const a = d.actor('A');
      await d.step(
        ['puzzle-limit', 'Puzzles', 'A'],
        'Ask for a chess puzzle with no starts remaining',
        'The alert offers a link to Usage',
        async () => {
          await a.hit(H.gameMenu('chess'), H.gameChoice('puzzle'));
          await a.see(H.puzzleFeedSetup);
          await a.hit(H.puzzleFeedStart);
          await a.see(H.puzzleFeedLimit);
          await a.see('puzzle-feed-limit-action', 'View usage');
        }
      );
      await d.step(
        ['usage', 'Usage', 'A'],
        'Check the remaining allowance',
        'Usage shows the configured limit without an upgrade prompt',
        async () => {
          await a.hit('puzzle-feed-limit-action');
          await a.see('usage-puzzles-played', '0 / 0');
          await a.absent('usage-see-plans');
        }
      );
    },
  },
];
