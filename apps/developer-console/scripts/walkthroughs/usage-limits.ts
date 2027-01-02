import { expect } from '@playwright/test';
import { openSignInOptions } from '@product/app-shell-harness/anonymous-gestures';
import {
  expectPuzzlePlayable,
  startChessPuzzle,
} from '@product/app-shell-harness/space-gestures';
import { journey, spaceRoutes } from '@product/experience-harness/catalog';
import { Handles as H } from '@product/test-ids-shared/handles';
import { openGlobalMenu } from '@product/test-world-harness/driver-gestures';
import type { Director, Plan } from '@product/walkthrough-harness/director';
import { grantAccess, selectAccount } from './actions/account-actions';
import { ideaHint, pieceHint } from './actions/annotations';
import { openMode } from './actions/mode';
import { open } from './actions/people';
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
      await a.absent('usage-see-offer');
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

async function publishPuzzleLimit(d: Director) {
  await open(d);
  const admin = d.actor('B');
  await d.step(
    ['configure', 'Access rules', 'B'],
    'Set a global limit of zero puzzle starts with the local team account',
    'The administrator reviews and publishes the rule',
    async () => {
      await openSignInOptions(admin.ui);
      await selectAccount(admin, H.authMethodGoogle, 'admin@gmail.com');
      await grantAccess(admin, d.stack.web);
      await admin.see(H.accountSignOut);
      await admin.goto('/admin');
      const button = (name: string | RegExp) =>
        admin.page.getByRole('button', { name }).click();
      const field = (name: string) => admin.page.getByRole('textbox', { name });
      await button(/Access rules/);
      await button('Inspect global rules');
      await field('Rules (JSON)').fill(
        JSON.stringify({ 'puzzle.play.start': { value: 0 } })
      );
      await button('Review changes');
      await field('Reason for change').fill('Check guest puzzle guidance');
      await button('Publish rules');
      await expect(admin.page.getByText('Access rules saved')).toBeVisible();
    }
  );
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
        'An administrator sets a puzzle limit and a guest checks Usage after a refused start.',
      features: [
        'account',
        'games',
        'puzzles',
        'spaces',
        'chess',
        'observatory',
      ],
      roles: ['Guest', 'Administrator'],
      routes: [...spaceRoutes, '/more/usage', '/admin'],
      states: ['configure', 'puzzle-limit', 'usage'],
      sources: ['play/puzzle-limit-usage', 'play/puzzle-quota'],
    }),
    async perform(d) {
      await hosting(d, 'A', publishPuzzleLimit);
      const a = d.actor('A');
      await d.step(
        ['puzzle-limit', 'Puzzles', 'A'],
        'Ask for a chess puzzle with no starts remaining',
        'The alert offers a link to Usage',
        async () => {
          await openMode(a, 'puzzle', 'chess');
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
          await a.absent('usage-see-offer');
        }
      );
    },
  },
];
