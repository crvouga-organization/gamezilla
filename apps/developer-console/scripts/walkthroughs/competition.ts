import { expect } from '@playwright/test';
import {
  acceptBlack,
  becomeReady,
  expectInvitationToBlack,
  expectStartable,
  inviteToBlack,
  playGameSessionE4,
  readWhiteName,
  startReadyGame,
} from '@product/app-shell-harness/game-session-journey';
import {
  openGameSetupInSpace,
  stopActiveSpace,
} from '@product/app-shell-harness/journey-gestures';
import { startChessPuzzle } from '@product/app-shell-harness/space-gestures';
import { journey, spaceRoutes } from '@product/experience-harness/catalog';
import { Handles as H } from '@product/test-ids-shared/handles';
import type { Director, Plan } from '@product/walkthrough-harness/director';
import { ride } from './actions/arcade';
import { seeSessionMove } from './actions/board-moves';
import { type Finish, flag } from './actions/material';
import { openMode } from './actions/mode';
import { accounts, friends, privacy } from './actions/people';
import { formMatch, host, join, pair, queue } from './actions/play';
import { hosting } from './actions/variants';
import { finishSolution } from './puzzles';

function boardScores(rows: Element[]) {
  return rows.map((x) => Number(x.getAttribute('data-score')));
}
async function race(d: Director) {
  await ride(d);
  const a = d.actor('A');
  await d.step(
    ['finish', 'Light Cycles', 'A'],
    'Watch the riders contest the remaining rounds',
    'The game ends with one leader at the target or reaches its final round',
    async () => {
      await a.verify('Final scores agree with the stopping rule', async () => {
        await a.loc('game-result-close').waitFor({ timeout: 420000 });
        const scores = await a.page
          .locator('[data-testid^="game-session-board-score-"]')
          .evaluateAll(boardScores);
        const round = Number(
          await a.loc('game-session-board-round').getAttribute('data-round')
        );
        expect(scores).toHaveLength(4);
        const [top = 0, next = 0] = [...scores].sort((x, y) => y - x);
        expect(round === 15 || (top === 3 && next < top)).toBe(true);
        return 'Round ' + round + ' · ' + scores.join(' / ');
      });
      await a.see('game-result-close');
    }
  );
  await d.step(
    ['final', 'Light Cycles', 'A'],
    'Close the result and review the final standings',
    'The game has ended and offers another game',
    async () => {
      await a.hit('game-result-close');
      await a.see('game-session-rematch');
      await a.absent('game-session-start');
    }
  );
}
async function seats(d: Director) {
  const preset = '3+2';
  await hosting(d, 'A', accounts);
  const a = d.actor('A'),
    b = d.actor('B');
  await d.step(
    ['choice', 'Private chess', 'AB'],
    'Join and select ' + preset,
    'A timed table can be created in the shared space',
    async () => {
      await join(b, a);
      await openGameSetupInSpace(a.ui, 'chess', 'vs-human');
      await a.hit('game-clock-' + preset);
      await expect(a.loc('game-clock-' + preset)).toBeChecked();
      await a.see('game-session-create');
    }
  );
  await d.step(
    ['seated', 'Private chess', 'AB'],
    'Invite Basil to play Black and ready both seats',
    'Both people agree on the ' + preset + ' time control',
    async () => {
      await inviteToBlack(a.ui, (id) =>
        a.loc(id).filter({ hasText: b.handle }).click()
      );
      await b.see('game-session-black-accept');
      await acceptBlack(b.ui);
      await d.together('AB', async (p) => {
        await expect(p.page.getByText(/3 min +\+ 2 sec/).first()).toBeVisible();
        await becomeReady(p.ui);
      });
      await expectStartable(a.ui);
    }
  );
}
async function timed(d: Director) {
  await seats(d);
  const a = d.actor('A');
  await d.step(
    ['running', 'Private chess', 'A'],
    'Start the clock',
    'White spends time while Black has three minutes',
    async () => {
      await startReadyGame(a.ui);
      await d.together('AB', async (p) => {
        await p.see('game-session-black-clock', '3:00');
        await expect(p.loc('game-session-white-clock')).toContainText(
          /2:[0-5][0-9]/,
          { timeout: 12000 }
        );
      });
    }
  );
  await d.step(
    ['opponent', 'Private chess', 'A'],
    'Advance the king pawn',
    'Black’s clock starts while White’s stays still on both boards',
    async () => {
      await playGameSessionE4(a.ui);
      await d.together('AB', async (p) => {
        await seeSessionMove(p, 1, 'e4');
        const white = p.loc('game-session-white-clock'),
          black = p.loc('game-session-black-clock');
        await expect(black).toContainText(/2:[0-5][0-9]/, { timeout: 12000 });
        const remaining = await white.innerText();
        await expect(black).not.toHaveText(await black.innerText());
        await p.see('game-session-white-clock', remaining);
      });
    }
  );
}
async function blockedInvitation(d: Director) {
  await accounts(d);
  await friends(d);
  await privacy(d, true);
  const a = d.actor('A'),
    b = d.actor('B'),
    c = d.actor('C');
  await d.step(
    ['separate', 'Private chess', 'AC'],
    'Host a table for Clara after blocking Basil',
    'Clara is in Alice’s space. Basil is outside it.',
    async () => {
      await host(a);
      await join(c, a);
      await b.absent(H.spaceClose);
    }
  );
  await d.step(
    ['invite', 'Private chess', 'A'],
    'Offer Black to Clara',
    'The unrelated block does not stop Clara’s invitation. Basil has no invitation.',
    async () => {
      await inviteToBlack(a.ui, (id) =>
        a.loc(id).filter({ hasText: c.handle }).click()
      );
      await expectInvitationToBlack(await readWhiteName(a.ui))(c.ui);
      await c.see('game-session-black-accept');
      await b.absent('game-session-black-invitation');
      await b.absent('game-session-black-accept');
    }
  );
  await d.step(
    ['occupy', 'Private chess', 'C'],
    'Take the invited seat',
    'The other player occupies the reserved seat',
    async () => {
      await acceptBlack(c.ui);
      await a.see('game-session-black-person', c.handle);
      await c.see('game-session-black-you');
      await b.absent('game-session-content');
    }
  );
}
async function newSpace(d: Director, id: string) {
  const b = d.actor('B');
  await d.step(
    [id, 'Spaces', 'B'],
    'Stop Basil’s space and open a fresh one',
    'The new space offers the game menu',
    async () => {
      await stopActiveSpace(b.ui);
      await b.hit(H.spaceStoppedBack);
      await b.see(H.spaceStart);
      await host(b);
    }
  );
}
async function puzzleRating(d: Director) {
  await hosting(d);
  const b = d.actor('B');
  await d.step(
    ['solve', 'Puzzles', 'B'],
    'Solve a puzzle in Basil’s space',
    'The puzzle has a rated result',
    async () => {
      await startChessPuzzle(b.ui);
      await finishSolution(b);
    }
  );
  let rating = '';
  await d.step(
    ['baseline', 'Puzzles', 'B'],
    'Check the puzzle rating before a match',
    'Basil has a provisional rating and one solved puzzle',
    async () => {
      await b.hit(H.navBack);
      const setup = b.loc(H.puzzleFeedSetup);
      await setup.or(b.loc(H.spaceModes)).first().waitFor();
      if (await setup.isVisible()) await b.hit(H.navBack);
      await openMode(b, 'history', 'chess');
      await b.hit(H.gameChoice('stats'));
      await b.see(H.chessStatsElo, '?');
      await b.see(H.chessStatsSolved, '1');
      rating = await b.loc(H.chessStatsElo).innerText();
    }
  );
  await newSpace(d, 'before-match');
  await queue(d, 'AB', '5+0', 'rated');
  await pair(d, 'B');
  await newSpace(d, 'after-match');
  await d.step(
    ['unchanged', 'Puzzles', 'B'],
    'Inspect the same solver after resigning the match',
    'The puzzle rating, solve count and puzzle log are unchanged',
    async () => {
      await openMode(b, 'history', 'chess');
      await b.hit(H.gameChoice('stats'));
      await b.see(H.chessStatsSolved, '1');
      await b.see(H.chessStatsPlayed, '1');
      await expect(b.loc(H.chessStatsElo)).toHaveText(rating);
      await b.hit('chess-stats-open-log');
      await b.see('chess-stats-log', 'Solved');
    }
  );
}
async function searches(d: Director) {
  await hosting(d);
  await queue(d, d.all);
  const a = d.actor('A');
  for (let i = 1; i <= 10; i++) {
    await d.step(
      ['cancel-' + i, 'Guest matchmaking', 'A'],
      'Stop search ' + i,
      'A cancellation returns the guest to the menu without a game',
      async () => {
        await a.hit(H.navBack);
        await a.see(H.spaceModes);
        await a.absent('multiplayer-waiting');
        await a.absent('multiplayer-game');
      }
    );
    await d.step(
      ['restart-' + i, 'Guest matchmaking', 'A'],
      'Start another search after ' + i + ' cancellations',
      'The guest can wait again and can still stop',
      async () => {
        await openMode(a, 'multiplayer', 'chess');
        await a.see('multiplayer-find');
        await a.absent('multiplayer-games-left');
        await a.hit('multiplayer-find');
        await a.see('multiplayer-waiting');
        await a.see(H.navBack);
        await a.absent('multiplayer-game');
      }
    );
  }
}
export const competition: Plan[] = [
  {
    spec: journey({
      id: 'guest-searches',
      title: 'Keep searching as a guest after ten cancellations',
      description:
        'A guest stops ten searches before pairing and can still queue for another.',
      features: ['games', 'chess', 'matchmaking'],
      roles: ['Guest host'],
      routes: spaceRoutes,
      states: ['waiting', 'cancelled', 'eligible again'],
      sources: ['play/finding-an-opponent'],
    }),
    perform: searches,
  },

  {
    spec: journey({
      id: 'separate-ratings',
      title: 'Keep puzzle results separate from blitz',
      description:
        'Basil solves a chess puzzle, resigns a matched game after the opening, then checks puzzle progress again.',
      features: ['games', 'chess', 'matchmaking', 'puzzles'],
      roles: ['Opponent', 'Solver'],
      routes: spaceRoutes,
      states: [
        'solved',
        'provisional rating',
        'waiting',
        'paired',
        'resigned',
        'unchanged rating',
      ],
      sources: ['play/puzzle-stats-summary'],
    }),
    perform: puzzleRating,
  },

  {
    spec: journey({
      id: 'unrelated-block',
      title: 'Invite a third player after a block',
      description:
        'After blocking Basil, Alice can still offer the second seat at a private table to Clara.',
      features: ['games', 'chess', 'friends', 'spaces'],
      roles: ['Host', 'Blocked friend', 'Guest'],
      routes: spaceRoutes,
      states: ['friends', 'blocked', 'invitation', 'reserved seat', 'accepted'],
      sources: ['play/game-session-invitations'],
    }),
    perform: blockedInvitation,
  },

  {
    spec: journey({
      id: 'timed-table',
      title: 'Private chess with an increment',
      description:
        'Choose the 3+2 preset and watch each clock before and after the opening move.',
      features: ['games', 'chess'],
      routes: spaceRoutes,
      roles: ['White', 'Black'],
      states: ['clock choice', 'ready', 'running', 'clock switch'],
      sources: ['play/game-sessions'],
    }),
    perform: timed,
  },
  {
    spec: journey({
      id: 'race-finish',
      title: 'Light Cycles to the last round',
      description:
        'Follow a four-rider arena to a result and check the final scores.',
      features: ['games', 'light-cycles'],
      routes: spaceRoutes,
      roles: ['Rider'],
      states: ['steering', 'next round', 'final scores'],
      sources: ['light-cycles/light-cycles-bots-and-modes'],
    }),
    perform: race,
  },
];

async function endgame(d: Director, kind: Finish) {
  if (kind === 'table') {
    await seats(d);
    const white = d.actor('A');
    await d.step(
      ['start', 'Private chess', 'A'],
      'Start the 3+2 game',
      'Both boards are ready',
      async () => {
        await startReadyGame(white.ui);
        await d.together('AB', (p) => p.see('game-session-board'));
      }
    );
    await flag(d, [white, d.actor('B')], kind);
  } else {
    await hosting(d);
    await queue(d, d.all, '1+0');
    const { white, black } = await formMatch(d, 'B');
    await flag(d, [white, black], kind);
  }
}
for (const [kind, title, source] of [
  ['table', 'A bare king at a private table', 'chess/game-session-material'],
  ['bare', 'A bare king in a matched game', 'play/matched-game-cannot-win'],
  ['knight', 'A king and knight in a matched game', 'chess/multiplayer-clock'],
] as const)
  competition.push({
    spec: journey({
      id: 'flag-' + kind,
      title,
      description:
        'Play the exchanges on both boards and watch the clock expire with White to move.',
      roles: ['Player', 'Opponent'],
      features:
        kind === 'table'
          ? ['games', 'chess', 'spaces']
          : ['games', 'chess', 'matchmaking'],
      routes: spaceRoutes,
      states: [
        'timed play',
        'exchange',
        'endgame',
        'timeout',
        kind === 'knight' ? 'win' : 'draw',
      ],
      sources: [source],
    }),
    perform: (d) => endgame(d, kind),
  });
