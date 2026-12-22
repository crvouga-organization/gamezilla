import { Handles as H } from '@libs/test-ids-shared-ts/handles';
import type { Director, Player } from '@libs/walkthrough-harness-ts/director';
import { expect } from '@playwright/test';
import { mistakeMark, solutionArrow } from './actions/annotations';
import { accounts, open } from './actions/people';
import { reach, setup, solve, start, training } from './puzzles';

const teachingPuzzle = '00QF0';
const assistant = 'puzzle-assistant';
const square = 'button[data-square]';
async function hints(d: Director, a: Player) {
  await d.step(
    ['setup-move', 'Guidance', 'A'],
    'Read the setup move and current side',
    'The opening move is visible and announced with the side to play',
    async () => {
      await a.see(H.chessPuzzleMovePly(0));
      await a.see(H.chessPuzzleAnnouncement, 'Setup move:');
      await expect(a.loc(H.chessPuzzleAnnouncement)).toContainText(
        /(White|Black) to move/
      );
    }
  );
  await d.step(
    ['idea', 'Guidance', 'A'],
    'Ask what to look for',
    'The companion names the idea and the board marks no piece',
    async () => {
      await a.hit(H.chessPuzzleActionHint);
      await a.attribute(assistant, 'data-observation', 'idea');
      await expect(
        a.page.locator(square + '[aria-label*="Hint:"]')
      ).toHaveCount(0);
    }
  );
  await d.step(
    ['piece', 'Guidance', 'A'],
    'Ask for the first hint',
    'One available piece is identified by its accessible name',
    async () => {
      await a.hit(H.chessPuzzleActionHint);
      await a.verify('The piece is identified', async () => {
        const hint = a.page.locator(square + '[aria-label*="Hint:"]');
        await expect(hint).toHaveCount(1);
        return (await hint.getAttribute('aria-label')) ?? '';
      });
    }
  );
  await d.step(
    ['choices', 'Guidance', 'A'],
    'Ask for the line and pick up the indicated piece by keyboard',
    'The board marks the solution destination alongside the legal choices',
    async () => {
      await a.hit(H.chessPuzzleActionHint);
      await a.page
        .locator(square + '[aria-label*="Solution: move"]')
        .press('Enter');
      await solutionArrow(a);
      await a.verify('Legal solution destination', async () => {
        const dest = a.page.locator(
          square +
            '[aria-label*="Solution destination"][aria-label*="Legal destination"]'
        );
        await expect(dest).toHaveCount(1);
        return (await dest.getAttribute('aria-label')) ?? '';
      });
    }
  );
}
async function mistake(d: Director) {
  await open(d);
  const a = d.actor('A');
  await d.step(
    ['start', 'Chess puzzles', 'A'],
    'Open the seeded knight puzzle from its link',
    'The requested game position has a playable board and hints',
    async () => {
      await a.goto('/chess/puzzle/' + teachingPuzzle);
      await a.attribute(assistant, 'data-puzzle', teachingPuzzle);
      await a.see(H.chessPuzzleBoard);
      await a.see(H.chessPuzzleActionHint);
    }
  );
  await hints(d, a);
  await d.step(
    ['error', 'Analysis', 'A'],
    'Play a legal alternative outside the indicated line',
    'A wrong move is explained and held for retry',
    async () => {
      const other = a.page.locator(
        square +
          '[aria-label*="Legal destination"]:not([aria-label*="Solution destination"])'
      );
      const destination = await other.first().getAttribute('data-square');
      await other.first().press('Enter');
      await a.see(assistant, 'Wrong move');
      await a.attribute(assistant, 'data-purpose', 'wrong');
      await a.attribute(assistant, 'data-observation', 'hanging piece');
      await a.see(H.chessPuzzleActionRetry);
      await mistakeMark(a, destination);
    }
  );
  await d.step(
    ['silence', 'Analysis', 'A'],
    'Mute the companion',
    'Muting speech preserves the current diagnosis and retry action',
    async () => {
      await a.hit(assistant + '-settings', 'companion-mute');
      await a.attribute(assistant, 'data-muted', 'true');
      await a.attribute(assistant, 'data-speaking', 'false');
      await a.hit('companion-settings-close');
      await a.see(assistant, 'Wrong move');
      await a.see(H.chessPuzzleActionRetry);
    }
  );
  await restoreError(d, a);
}
async function restoreError(d: Director, a: Player) {
  await d.step(
    ['restore', 'Recovery', 'A'],
    'Reload after an incorrect move',
    'The same puzzle keeps its incorrect attempt and the retry remains available',
    async () => {
      await a.page.reload();
      await a.attribute(assistant, 'data-puzzle', teachingPuzzle);
      await a.attribute(assistant, 'data-purpose', 'wrong');
      await a.attribute(assistant, 'data-observation', 'hanging piece');
      await a.see(H.chessPuzzleActionRetry);
    }
  );
  await d.step(
    ['retry', 'Recovery', 'A'],
    'Retry the position',
    'The previous diagnosis clears and play resumes on the same puzzle',
    async () => {
      await a.hit(H.chessPuzzleActionRetry);
      await a.attribute(assistant, 'data-puzzle', teachingPuzzle);
      await a.attribute(assistant, 'data-observation', 'ready');
      await a.absent(H.chessPuzzleActionRetry);
      await a.see(H.chessPuzzleBoard);
    }
  );
}
async function forks(d: Director) {
  const a = await setup(d, accounts);
  await d.step(
    ['themes', 'Themes', 'A'],
    'Find forks in the theme chooser',
    'The chess theme list includes Fork',
    async () => {
      await a.hit('puzzle-theme-settings');
      await a.see(H.chessPuzzleFeedThemeOption('fork'), 'Fork');
    }
  );
  await d.step(
    ['fork', 'Themes', 'A'],
    'Select only Fork and return to the feed',
    'The filtered feed has matching local puzzles',
    async () => {
      await a.hit(H.chessPuzzleFeedThemeOption('fork'));
      await a.page.keyboard.press('Escape');
      await a.see('puzzle-theme-settings', '1 chosen');
      await a.verify('Matching puzzles', async () => {
        const pool = a.loc(H.chessPuzzleFeedPool);
        await expect(pool).toContainText(/[1-9][0-9,]* matching/, {
          timeout: 30000,
        });
        return pool.innerText();
      });
    }
  );
  await d.step(
    ['practice', 'Themes', 'A'],
    'Start the filtered practice session',
    'A playable position and its opening move appear',
    async () => {
      await a.hit(H.chessPuzzleStart);
      await a.see(H.chessPuzzleBoard);
      await a.see(H.chessPuzzleMovePly(0));
      await a.see(H.chessPuzzleActionHint);
    }
  );
}
export const guidance = [
  training(
    {
      id: 'puzzle-mistake',
      title: 'Recover from a wrong move',
      description:
        'Read both hints, choose a different legal move, mute the companion and restore the failed attempt before retrying.',
      states: ['opening', 'legal moves', 'wrong', 'muted', 'reloaded', 'retry'],
      sources: [
        'chess/puzzle-accessibility',
        'chess/puzzle-assistant',
        'chess/puzzle-assistant-context',
        'chess/puzzle-assistant-accessibility',
        'chess/solve-move-rules',
        'games/puzzle-accessibility',
        'games/puzzle-opponent',
        'games/puzzle-refusals',
        'runtime/puzzle-return',
        'chess-board/board-annotations',
        'chess-board/board-feedback',
      ],
    },
    mistake
  ),
  training(
    {
      id: 'fork-feed',
      title: 'Practise chess forks',
      description:
        'Filter a personal feed by theme and start a matching practice position.',
      states: ['themes', 'filtered', 'playable'],
      sources: ['chess/puzzle-feed', 'games/puzzle-feed'],
    },
    forks
  ),
];
async function history(d: Director) {
  const a = await start(d);
  await solve(d, a);
  await results(d, a);
}
async function results(d: Director, a: Player) {
  await d.step(
    ['score', 'Statistics', 'A'],
    'Review progress after solving',
    'The first rated puzzle is recorded once with a provisional rating',
    async () => {
      await a.hit(H.navBack);
      const setup = a.loc(H.chessPuzzleSetup);
      await setup
        .or(a.loc(H.gameChoice('history')))
        .first()
        .waitFor();
      if (await setup.isVisible()) await a.hit(H.navBack);
      await a.hit(H.gameChoice('history'), H.gameChoice('stats'));
      await a.see(H.chessStatsElo, '?');
      await a.see(H.chessStatsPlayed, '1');
      await a.see(H.chessStatsSolved, '1');
      await a.see('chess-stats-accuracy', '100%');
      await a.see('chess-stats-rated-count', '1');
    }
  );
  await d.step(
    ['history', 'Statistics', 'A'],
    'Inspect the latest result',
    'The game log has a solved entry with the puzzle rating',
    async () => {
      await a.hit('chess-stats-open-log');
      await a.see('chess-stats-log', 'Solved');
      await expect(a.loc('chess-stats-log')).toContainText(/Solved\s*[0-9]+/);
    }
  );
}
async function allowance(d: Director) {
  const a = await setup(d);
  await d.step(
    ['unused', 'Guest allowance', 'A'],
    'Check today’s allowance',
    'A fresh guest begins with twenty rated puzzles at the initial target',
    async () => {
      await a.see('chess-puzzle-remaining-today', '20');
      await a.see(H.chessPuzzleFeedTarget, '1500');
    }
  );
  await d.step(
    ['started', 'Guest allowance', 'A'],
    'Start one rated puzzle',
    'Starting a rated attempt consumes one puzzle',
    async () => {
      await a.hit(H.chessPuzzleStart);
      await a.see(H.chessPuzzleBoard);
      await a.see('chess-puzzle-remaining-today', '19');
    }
  );
  await d.step(
    ['reopen', 'Guest allowance', 'A'],
    'Return to the ongoing attempt',
    'Reloading the same board does not charge a second puzzle',
    async () => {
      await a.page.reload();
      await a.see(H.chessPuzzleBoard);
      await a.see('chess-puzzle-remaining-today', '19');
    }
  );
}
guidance.push(
  training(
    {
      id: 'solved-log',
      title: 'The first rated solve',
      description:
        'Finish a chess puzzle, check the provisional rating and find the saved result in the log.',
      states: ['solved', 'provisional', 'recorded'],
      sources: ['games/puzzle-rating', 'games/puzzle-stats'],
    },
    history
  ),
  training(
    {
      id: 'guest-allowance',
      title: 'Count a puzzle only once',
      description:
        'Check the allowance before and after starting a rated attempt, then reload.',
      states: ['unused', 'started', 'reopened'],
      sources: ['games/puzzle-quota', 'games/puzzle-limits-by-kind'],
    },
    allowance
  )
);
async function carry(d: Director) {
  const a = await start(d);
  await d.step(
    ['away', 'Offline', 'A'],
    'Disconnect from the service',
    'Hints and the current board remain playable locally',
    async () => {
      await a.page.context().setOffline(true);
      await a.see(H.statusConnectionMissing);
      await a.see(H.chessPuzzleActionHint);
    }
  );
  await solve(d, a);
  const id = await a.loc(assistant).getAttribute('data-puzzle');
  if (!id) throw Error('No solved puzzle identifier');
  await d.step(
    ['reopen', 'Offline', 'A'],
    'Reopen before going online',
    'The same puzzle reopens with its solved result',
    async () => {
      await a.page.reload();
      await a.see(H.statusConnectionMissing);
      await a.attribute(assistant, 'data-puzzle', id);
      await a.attribute(H.chessPuzzleSummary, 'data-outcome', 'solved');
    }
  );
  await d.step(
    ['online', 'Reconnect', 'A'],
    'Restore service',
    'The puzzle remains solved after reconnecting',
    async () => {
      await a.page.context().setOffline(false);
      await a.absent(H.statusConnectionMissing);
      await a.attribute(H.chessPuzzleSummary, 'data-outcome', 'solved');
    }
  );
  await results(d, a);
}
const remaining = 'chess-puzzle-remaining-today';
async function skip(a: Player, seen: Set<string>, left: number) {
  await expect(a.loc(remaining)).toHaveText(
    new RegExp('^' + left + ' rated puzzles? remaining today'),
    { timeout: 15000 }
  );
  await a.see(H.chessPuzzleActionSkip);
  const id = await a.loc(assistant).getAttribute('data-puzzle');
  if (!id) throw Error('Missing puzzle identifier');
  const unrated = await unratedAttempt(a);
  await a.verify('Only an unrated attempt can repeat a puzzle', async () => {
    if (!unrated && seen.has(id)) throw Error('Repeated rated puzzle ' + id);
    seen.add(id);
    return id + (unrated ? ' · unrated' : ' · rated');
  });
  await a.hit(H.chessPuzzleActionSkip);
  await a.see(H.chessPuzzleSummary, 'skipped');
  await a.hit(H.chessPuzzleSummaryNext);
  return id;
}
async function nextPuzzle(a: Player, previous: string, left: number) {
  const panel = a.loc(assistant);
  await expect(panel).toHaveAttribute('data-puzzle', /.+/, { timeout: 15000 });
  await expect(panel).not.toHaveAttribute('data-puzzle', previous);
  await a.see(H.chessPuzzleActionSkip);
  let expected = left;
  await expect
    .poll(
      async () => {
        expected = (await unratedAttempt(a)) ? left : left - 1;
        return (
          (await a.loc(remaining).innerText()).match(
            /^([0-9]+) rated puzzles? remaining today/
          )?.[1] === String(expected)
        );
      },
      { timeout: 15000, message: 'Only a rated puzzle spends a slot' }
    )
    .toBe(true);
  return expected;
}
async function unratedAttempt(a: Player) {
  return /\bUnrated\b/.test(await a.page.locator('body').innerText());
}
async function quota(d: Director) {
  const a = await start(d);
  const seen = new Set<string>();
  let left = 19;
  for (let i = 1; left > 0 && i <= 35; i++) {
    await d.step(
      ['skip-' + i, 'Allowance', 'A'],
      'Skip attempt ' + i + ' and open the next',
      'Only a new rated attempt consumes a puzzle',
      async () => {
        const id = await skip(a, seen, left);
        left = await nextPuzzle(a, id, left);
      }
    );
  }
  expect(left).toBe(0);
  await d.step(
    ['limit', 'Allowance', 'A'],
    'Finish the last rated attempt',
    'The guest sees a sign-in invitation and an option to come back tomorrow',
    async () => {
      await skip(a, seen, 0);
      await a.see('chess-puzzle-limit', 'come back tomorrow');
      await a.see('chess-puzzle-limit-action', 'Sign in');
      await a.absent(H.chessPuzzleBoard);
    }
  );
  await d.step(
    ['signin', 'Sign in', 'A'],
    'Open the invitation',
    'Sign-in choices appear without a payment screen',
    async () => {
      await a.hit('chess-puzzle-limit-action');
      await a.see(H.authMethodGoogle);
      await a.see(H.authMethodApple);
    }
  );
}
async function lookBack(d: Director) {
  const a = await start(d);
  await hints(d, a);
  await d.step(
    ['line', 'Review', 'A'],
    'Play the indicated move',
    'The solver can inspect the earlier position',
    async () => {
      await a.page
        .locator(square + '[aria-label*="Solution destination"]')
        .press('Enter');
      await a.see(H.chessPuzzleMovePly(1));
      await reach(a, H.chessPuzzleMoveNav('start'));
    }
  );
  await d.step(
    ['earlier', 'Review', 'A'],
    'Go back to the setup position',
    'The companion explains why play cannot continue from an earlier move',
    async () => {
      await a.hit(H.chessPuzzleMoveNav('start'));
      await a.see(assistant, 'Return to the latest move');
      if (await a.loc(H.chessPuzzleActionHint).isVisible())
        await expect(a.loc(H.chessPuzzleActionHint)).toBeDisabled();
    }
  );
  await d.step(
    ['latest', 'Review', 'A'],
    'Jump back to the current move',
    'The review warning clears and the most recent position returns',
    async () => {
      await reach(a, H.chessPuzzleMoveNav('end'));
      await a.hit(H.chessPuzzleMoveNav('end'));
      await a.see(H.chessPuzzleBoard);
      await expect(a.loc(assistant)).not.toContainText(
        'Return to the latest move'
      );
    }
  );
}
guidance.push(
  training(
    {
      id: 'guest-carry',
      title: 'Keep an offline guest solve',
      description:
        'Close and reopen an offline solve, reconnect and verify the single entry and accuracy.',
      states: ['offline', 'reopened', 'solved', 'synced'],
      sources: ['games/puzzle-guest-carryover'],
    },
    carry
  ),
  training(
    {
      id: 'guest-limit',
      title: 'Twenty rated puzzles',
      description:
        'Play through a full guest allowance using Skip, check for repeated puzzles and open the sign-in invitation.',
      states: ['unplayed', 'skipped', 'daily limit', 'sign in'],
      sources: ['games/puzzle-exhaust', 'games/puzzle-limit-upgrade'],
    },
    quota
  ),
  training(
    {
      id: 'earlier-move',
      title: 'Look back during a puzzle',
      description:
        'Review the setup after a hinted move and return to the latest position.',
      states: ['hint', 'earlier position', 'guidance', 'latest'],
      sources: ['chess/puzzle-refusals', 'games/puzzle-refusals'],
    },
    lookBack
  )
);
