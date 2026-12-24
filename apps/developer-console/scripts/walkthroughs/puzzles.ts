// @io-wall-ok platform
import { solveChessPuzzleByHint } from '@product/app-shell-harness/puzzle-gestures';
import {
  expectPuzzlePlayable,
  startChessPuzzle,
} from '@product/app-shell-harness/space-gestures';
import { Handles as H } from '@product/test-ids-shared/handles';
import type {
  Director,
  Plan,
  Player,
} from '@product/walkthrough-harness/director';
import { journey, spaceRoutes } from '@product/experience-harness/catalog';
import { expect } from '@playwright/test';
import { accounts, open } from './actions/people';
import { hosting } from './actions/variants';

const moreCommands = ['game-session-commands', 'game-command-more'];
export async function reach(a: Player, handle: string) {
  for (const more of moreCommands) {
    if (await a.loc(handle).isVisible()) break;
    if (await a.loc(more).isVisible()) await a.hit(more);
  }
  await a.see(handle);
}

export async function start(d: Director) {
  await hosting(d, 'A');
  const a = d.actor('A');
  await d.step(
    ['start', 'Chess puzzles', 'A'],
    'Open a puzzle',
    'The board and hints are available with the initial position',
    async () => {
      await startChessPuzzle(a.ui);
      await expectPuzzlePlayable(a.ui);
      await a.see(H.chessPuzzleBoard);
      await a.see(H.chessPuzzleActionHint);
    }
  );
  return a;
}
export async function finishSolution(a: Player) {
  await solveChessPuzzleByHint(a.ui).catch(async (e) => {
    if (!(await a.loc(H.chessPuzzleSummary).isVisible())) throw e;
  });
  await a.attribute(H.chessPuzzleSummary, 'data-outcome', 'solved');
}
export async function solve(d: Director, a: Player) {
  await d.step(
    ['solve', 'Solution', 'A'],
    'Follow the move hints',
    'Solving ends interactive play and offers another puzzle',
    async () => {
      await finishSolution(a);
      await a.see(H.chessPuzzleSummaryNext);
      await a.absent(H.chessPuzzleActionHint);
    }
  );
}
async function copyLink(a: Player) {
  await a.page.bringToFront();
  await a.page
    .context()
    .grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: new URL(a.page.url()).origin,
    });
  await reach(a, H.chessPuzzleShareLink);
  await a.hit(H.chessPuzzleShareLink);
  let path = '';
  await a.verify('Puzzle link copied', async () => {
    await expect
      .poll(async () => {
        const value = await a.page.evaluate(() =>
          navigator.clipboard.readText()
        );
        path = new URL(value, a.page.url()).pathname;
        return path;
      })
      .toMatch(/^\/chess\/puzzle\/[^/]+$/);
    return path;
  });
  return path;
}
async function shared(d: Director) {
  const a = await start(d),
    b = d.actor('B');
  let path = '';
  await d.step(
    ['copy', 'Sharing', 'A'],
    'Copy a link to this position',
    'Only Alice has an open puzzle',
    async () => {
      path = await copyLink(a);
      await b.absent(H.chessPuzzleBoard);
    }
  );
  await d.step(
    ['follow', 'Sharing', 'B'],
    'Open the copied link on another device',
    'Basil can open the shared puzzle independently',
    async () => {
      await b.goto(path);
      await expectPuzzlePlayable(b.ui);
      await b.see(H.chessPuzzleBoard);
      await b.absent(H.chessPuzzleLinkUnavailable);
      await a.see(H.chessPuzzleBoard);
      const id = await a.loc('puzzle-assistant').getAttribute('data-puzzle');
      if (!id) throw Error('Missing shared puzzle identifier');
      await b.attribute('puzzle-assistant', 'data-puzzle', id);
    }
  );
  await d.step(
    ['hint', 'Sharing', 'B'],
    'Ask for a hint on the second device',
    'Only Basil sees the highlighted piece on the shared puzzle',
    async () => {
      await b.hit(H.chessPuzzleActionHint);
      await b.attribute('puzzle-assistant', 'data-observation', 'idea');
      await b.hit(H.chessPuzzleActionHint);
      const hinted = 'button[data-square][aria-label*="Hint:"]';
      await b.verify('Hint stays on the recipient’s board', async () => {
        await expect(b.page.locator(hinted)).toHaveCount(1);
        await expect(a.page.locator(hinted)).toHaveCount(0);
        return 'One highlighted piece for Basil, none for Alice';
      });
    }
  );
}
async function resume(d: Director) {
  const a = await start(d);
  let link = '';
  await d.step(
    ['identify', 'Recovery', 'A'],
    'Copy the unfinished puzzle’s link',
    'A stable puzzle identifier is available',
    async () => {
      link = await copyLink(a);
    }
  );
  await d.step(
    ['reload', 'Recovery', 'A'],
    'Reload with an unfinished position',
    'The same playable puzzle returns without a result',
    async () => {
      await a.page.reload();
      await a.see(H.chessPuzzleBoard);
      const after = await copyLink(a);
      await a.verify('Same puzzle', async () => {
        expect(after).toEqual(link);
        return after;
      });
      await a.absent(H.chessPuzzleSummary);
    }
  );
  await solve(d, a);
}
async function disconnected(d: Director) {
  const a = await start(d);
  await d.step(
    ['lose', 'Offline', 'A'],
    'Disconnect during a puzzle',
    'The current board and hints remain available',
    async () => {
      await a.page.context().setOffline(true);
      await a.see(H.statusConnectionMissing);
      await a.see(H.chessPuzzleBoard);
      await a.see(H.chessPuzzleActionHint);
    }
  );
  await solve(d, a);
  await d.step(
    ['restore', 'Recovery', 'A'],
    'Reconnect after solving',
    'Reconnection keeps the result and offers the next puzzle',
    async () => {
      await a.page.context().setOffline(false);
      await a.absent(H.statusConnectionMissing);
      await a.attribute(H.chessPuzzleSummary, 'data-outcome', 'solved');
      await a.hit(H.chessPuzzleSummaryNext);
      await expectPuzzlePlayable(a.ui);
      await a.absent(H.chessPuzzleSummary);
    }
  );
}
async function review(d: Director) {
  const a = await start(d);
  await solve(d, a);
  await d.step(
    ['moves', 'Review', 'A'],
    'Inspect the completed solution',
    'The review board has its recorded move list',
    async () => {
      await a.see(H.chessPuzzleBoard);
      await a.see(H.chessPuzzleMovePly(0));
      await reach(a, H.chessPuzzleMoveNav('start'));
    }
  );
  await d.step(
    ['begin', 'Review', 'A'],
    'Return to the start of the solution',
    'The forward control is available for stepping through the line',
    async () => {
      await a.hit(H.chessPuzzleMoveNav('start'));
      await a.see(H.chessPuzzleMoveNav('forward'));
      await expect(a.loc(H.chessPuzzleMoveNav('forward'))).toBeEnabled();
    }
  );
  await d.step(
    ['end', 'Review', 'A'],
    'Jump to the final position',
    'The solved result survives review and there is no further move to play',
    async () => {
      await reach(a, H.chessPuzzleMoveNav('end'));
      await a.hit(H.chessPuzzleMoveNav('end'));
      await a.attribute(H.chessPuzzleSummary, 'data-outcome', 'solved');
      await expect(a.loc(H.chessPuzzleMoveNav('forward'))).toBeDisabled();
    }
  );
}
export async function setup(d: Director, prepare: typeof open = open) {
  await hosting(d, 'A', prepare);
  const a = d.actor('A');
  await d.step(
    ['options', 'Feed', 'A'],
    'Open chess puzzle settings',
    'The solver can inspect how puzzles are selected',
    async () => {
      await a.hit(H.gameMenu('chess'), H.gameChoice('puzzle'));
      await a.see(H.chessPuzzleSetup);
    }
  );
  return a;
}
async function gate(d: Director) {
  const a = await setup(d);
  await d.step(
    ['locked', 'Feed', 'A'],
    'Check access before signing in',
    'The guest sees the feed restriction',
    async () => {
      await a.see(H.chessPuzzleFeedLocked);
    }
  );
}
async function customize(d: Director) {
  const a = await setup(d, accounts);
  const custom = H.chessPuzzleFeedModeSegment('custom');
  await d.step(
    ['select', 'Feed', 'A'],
    'Switch from automatic to custom selection',
    'The solver can set a personal difficulty target',
    async () => {
      await a.hit(custom);
      await a.see(H.chessPuzzleFeedCustomRatingValue);
      await a.see(H.chessPuzzleFeedCustomRatingIncrease);
    }
  );
  let value = '';
  await d.step(
    ['target', 'Feed', 'A'],
    'Increase the rating target',
    'The visible target changes and the feed remains available',
    async () => {
      const rating = a.loc(H.chessPuzzleFeedCustomRatingValue);
      const before = await rating.innerText();
      await a.hit(H.chessPuzzleFeedCustomRatingIncrease);
      await expect(rating).not.toHaveText(before);
      value = await rating.innerText();
      await a.see(H.chessPuzzleFeedCustomRatingValue, value);
    }
  );
  await d.step(
    ['restore', 'Feed', 'A'],
    'Reopen puzzle settings',
    'The signed-in solver keeps the chosen target',
    async () => {
      await a.page.reload();
      await a.see(H.chessPuzzleFeedCustomRatingValue, value);
    }
  );
}
async function stats(d: Director) {
  await hosting(d, 'A', accounts);
  const a = d.actor('A');
  await d.step(
    ['summary', 'Statistics', 'A'],
    'Open chess statistics before the first attempt',
    'The provisional rating starts at 1500 with no games played',
    async () => {
      await a.hit(
        H.gameMenu('chess'),
        H.gameChoice('history'),
        H.gameChoice('stats')
      );
      await a.see(H.chessStatsElo, '1500');
      await a.see(H.chessStatsPlayed, '0');
    }
  );
  await d.step(
    ['log', 'Statistics', 'A'],
    'Open the puzzle log',
    'A new solver has no attempts to inspect',
    async () => {
      await a.hit('chess-stats-open-log');
      await a.see('chess-stats-log');
    }
  );
}
type Detail = Pick<
  Plan['spec'],
  'id' | 'title' | 'description' | 'sources' | 'states'
>;
export function training(details: Detail, perform: Plan['perform']): Plan {
  return {
    spec: journey({
      ...details,
      routes:
        details.id === 'puzzle-mistake'
          ? ['/', '/chess/puzzle/:puzzleId']
          : details.id === 'puzzle-link'
            ? [...spaceRoutes, '/chess/puzzle/:puzzleId']
            : spaceRoutes,
      features: ['games', 'puzzles', 'chess'],
      roles:
        details.id === 'puzzle-link' ? ['Solver', 'Recipient'] : ['Solver'],
    }),
    perform,
  };
}
export const puzzles = [
  training(
    {
      id: 'puzzle-review',
      title: 'Replay the solution',
      description:
        'Finish a chess puzzle and inspect the recorded line from both ends.',
      states: ['solved', 'notation', 'first position', 'last position'],
      sources: [
        'games/puzzle-review',
        'chess/puzzle-review',
        'games/puzzle-refusals',
      ],
    },
    review
  ),
  training(
    {
      id: 'puzzle-offline',
      title: 'Solve while the network is down',
      description:
        'Finish an open puzzle during a disconnect and reconnect to continue playing.',
      states: ['disconnected', 'solved', 'reconnected', 'next'],
      sources: [
        'games/puzzle-interruption-recovery',
        'games/puzzle-offline',
        'games/puzzle-outcome-sync',
      ],
    },
    disconnected
  ),
  training(
    {
      id: 'puzzle-link',
      title: 'Share the current puzzle',
      description: 'Open a solver’s copied link on an independent browser.',
      states: ['copied', 'shared', 'private hint'],
      sources: ['games/puzzle-link'],
    },
    shared
  ),
  training(
    {
      id: 'puzzle-resume',
      title: 'Reload an unfinished position',
      description:
        'Compare the public puzzle identifiers before and after a reload, then finish the attempt.',
      states: ['unfinished', 'resumed', 'solved'],
      sources: ['games/puzzle-attempt-resume'],
    },
    resume
  ),
  training(
    {
      id: 'puzzle-gate',
      title: 'Feed settings as a guest',
      description: 'Check which controls require signing in.',
      states: ['guest', 'locked'],
      sources: ['games/puzzle-feed-gates'],
    },
    gate
  ),
  training(
    {
      id: 'puzzle-feed',
      title: 'Choose a personal target',
      description:
        'Switch to custom mode and check that the difficulty persists.',
      states: ['automatic', 'custom', 'remembered'],
      sources: [
        'games/puzzle-feed',
        'games/puzzle-custom-play',
        'games/puzzle-feed-sticks',
      ],
    },
    customize
  ),
  training(
    {
      id: 'puzzle-stats',
      title: 'An empty chess log',
      description:
        'Inspect a fresh solver’s provisional rating and puzzle history.',
      states: ['provisional', 'empty'],
      sources: ['games/puzzle-stats-summary'],
    },
    stats
  ),
];
