import { expect } from '@playwright/test';
import { Handles as H } from '@product/test-ids-shared/handles';
import type { Director, Player } from '@product/walkthrough-harness/director';
import {
  ideaHint,
  mistakeMark,
  pieceHint,
  solutionArrow,
} from './actions/annotations';
import { openMode } from './actions/mode';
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
      await a.see(H.puzzleFeedMovePly(0));
      await a.see(H.puzzleFeedAnnouncement, 'Setup move:');
      await expect(a.loc(H.puzzleFeedAnnouncement)).toContainText(
        /(White|Black) to move/
      );
    }
  );
  await d.step(
    ['idea', 'Guidance', 'A'],
    'Ask what to look for',
    'The companion names the idea and the board marks no piece',
    () => ideaHint(a)
  );
  await d.step(
    ['piece', 'Guidance', 'A'],
    'Ask for the first hint',
    'One available piece is identified by its accessible name',
    () => pieceHint(a)
  );
  await d.step(
    ['choices', 'Guidance', 'A'],
    'Ask for the line and pick up the indicated piece by keyboard',
    'The board marks the solution destination alongside the legal choices',
    async () => {
      await a.hit(H.puzzleFeedActionHint);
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
      await a.see(H.puzzleFeedBoard);
      await a.see(H.puzzleFeedActionHint);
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
      await a.see(H.puzzleFeedActionRetry);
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
      await a.see(H.puzzleFeedActionRetry);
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
      await a.see(H.puzzleFeedActionRetry);
    }
  );
  await d.step(
    ['retry', 'Recovery', 'A'],
    'Retry the position',
    'The previous diagnosis clears and play resumes on the same puzzle',
    async () => {
      await a.hit(H.puzzleFeedActionRetry);
      await a.attribute(assistant, 'data-puzzle', teachingPuzzle);
      await a.attribute(assistant, 'data-observation', 'ready');
      await a.absent(H.puzzleFeedActionRetry);
      await a.see(H.puzzleFeedBoard);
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
      await a.see(H.puzzleFeedThemeOption('fork'), 'Fork');
    }
  );
  await d.step(
    ['fork', 'Themes', 'A'],
    'Select only Fork and return to the feed',
    'The filtered feed has matching local puzzles',
    async () => {
      await a.hit(H.puzzleFeedThemeOption('fork'));
      await a.page.keyboard.press('Escape');
      await a.see('puzzle-theme-settings', '1 chosen');
      await a.verify('Matching puzzles', async () => {
        const pool = a.loc(H.puzzleFeedPool);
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
      await a.hit(H.puzzleFeedStart);
      await a.see(H.puzzleFeedBoard);
      await a.see(H.puzzleFeedMovePly(0));
      await a.see(H.puzzleFeedActionHint);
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
        'play/puzzle-accessibility',
        'play/puzzle-opponent',
        'play/puzzle-refusals',
        'app-shell/puzzle-return',
        'chess/board-annotations',
        'chess/board-feedback',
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
      sources: ['chess/puzzle-feed', 'play/puzzle-feed'],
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
      const setup = a.loc(H.puzzleFeedSetup);
      await setup.or(a.loc(H.spaceModes)).first().waitFor();
      if (await setup.isVisible()) await a.hit(H.navBack);
      await openMode(a, 'history', 'chess');
      await a.hit(H.gameChoice('stats'));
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
const remaining = 'puzzle-feed-remaining-today';

async function guestResume(d: Director) {
  const a = await setup(d);
  await d.step(
    ['ready', 'Guest puzzles', 'A'],
    'Check the initial difficulty',
    'The guest can start at the initial target without a daily countdown',
    async () => {
      await a.see(H.puzzleFeedTarget, '1500');
      await a.see(H.puzzleFeedStart);
      await a.absent(remaining);
    }
  );
  let id = '';
  await d.step(
    ['started', 'Guest puzzles', 'A'],
    'Start a rated puzzle',
    'The board is playable without a daily countdown',
    async () => {
      await a.hit(H.puzzleFeedStart);
      await a.see(H.puzzleFeedBoard);
      await a.see(H.puzzleFeedActionSkip);
      await a.absent(remaining);
      id = await puzzleId(a);
      expect(await unratedAttempt(a)).toBe(false);
    }
  );
  await d.step(
    ['reopen', 'Guest puzzles', 'A'],
    'Reload the ongoing attempt',
    'The same rated puzzle remains playable without signing in',
    async () => {
      await a.page.reload();
      await a.see(H.puzzleFeedBoard);
      await a.attribute(assistant, 'data-puzzle', id);
      await a.see(H.puzzleFeedActionSkip);
      await a.absent(remaining);
      await a.absent(H.puzzleFeedLimit);
      expect(await unratedAttempt(a)).toBe(false);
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
      sources: ['play/puzzle-rating', 'play/puzzle-stats'],
    },
    history
  ),
  training(
    {
      id: 'guest-resume',
      title: 'Resume a rated puzzle as a guest',
      description:
        'Start a rated puzzle and reload the same attempt without a daily countdown.',
      states: ['ready', 'started', 'reopened'],
      sources: ['play/puzzle-attempt-resume', 'play/puzzle-guest-play'],
    },
    guestResume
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
      await a.see(H.puzzleFeedActionHint);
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
      await a.attribute(H.puzzleFeedSummary, 'data-outcome', 'solved');
    }
  );
  await d.step(
    ['online', 'Reconnect', 'A'],
    'Restore service',
    'The puzzle remains solved after reconnecting',
    async () => {
      await a.page.context().setOffline(false);
      await a.absent(H.statusConnectionMissing);
      await a.attribute(H.puzzleFeedSummary, 'data-outcome', 'solved');
    }
  );
  await results(d, a);
}
async function puzzleId(a: Player) {
  const panel = a.loc(assistant);
  await expect(panel).toHaveAttribute('data-puzzle', /.+/, { timeout: 15000 });
  const id = await panel.getAttribute('data-puzzle');
  if (!id) throw Error('Missing puzzle identifier');
  return id;
}
async function unratedAttempt(a: Player) {
  return /\bUnrated\b/.test(await a.page.locator('body').innerText());
}
async function checkAttempt(a: Player, seen: Set<string>) {
  await a.see(H.puzzleFeedActionSkip);
  const id = await puzzleId(a);
  const unrated = await unratedAttempt(a);
  await a.verify('Only an unrated attempt can repeat a puzzle', async () => {
    if (!unrated && seen.has(id)) throw Error('Repeated rated puzzle ' + id);
    seen.add(id);
    return id + (unrated ? ' · unrated' : ' · rated');
  });
  return { id, unrated };
}
async function keepPlaying(d: Director) {
  const a = await start(d);
  const seen = new Set<string>();
  let rated = 0;
  for (let i = 1; rated < 20 && i <= 35; i++) {
    await d.step(
      ['skip-' + i, 'Guest puzzles', 'A'],
      'Skip attempt ' + i + ' and open the next',
      'The next puzzle opens without a countdown or a sign-in prompt',
      async () => {
        const { id, unrated } = await checkAttempt(a, seen);
        if (!unrated) rated++;
        await a.hit(H.puzzleFeedActionSkip);
        await a.see(H.puzzleFeedSummary, 'skipped');
        await a.hit(H.puzzleFeedSummaryNext);
        await a.see(H.puzzleFeedActionSkip);
        await expect(a.loc(assistant)).not.toHaveAttribute('data-puzzle', id);
        await a.absent(remaining);
        await a.absent(H.puzzleFeedLimit);
      }
    );
  }
  expect(rated).toBe(20);
  await d.step(
    ['continue', 'Guest puzzles', 'A'],
    'Inspect the board after twenty rated puzzles',
    'A different puzzle is playable as a guest without signing in or paying',
    async () => {
      await a.see(H.puzzleFeedBoard);
      await checkAttempt(a, seen);
      await a.absent(H.authMethodGoogle);
      await a.absent(H.billingScreen);
      await a.absent(H.puzzleFeedLimit);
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
      await a.see(H.puzzleFeedMovePly(1));
      await reach(a, H.puzzleFeedMoveNav('start'));
    }
  );
  await d.step(
    ['earlier', 'Review', 'A'],
    'Go back to the setup position',
    'The companion explains why play cannot continue from an earlier move',
    async () => {
      await a.hit(H.puzzleFeedMoveNav('start'));
      await a.see(assistant, 'Return to the latest move');
      if (await a.loc(H.puzzleFeedActionHint).isVisible())
        await expect(a.loc(H.puzzleFeedActionHint)).toBeDisabled();
    }
  );
  await d.step(
    ['latest', 'Review', 'A'],
    'Jump back to the current move',
    'The review warning clears and the most recent position returns',
    async () => {
      await reach(a, H.puzzleFeedMoveNav('end'));
      await a.hit(H.puzzleFeedMoveNav('end'));
      await a.see(H.puzzleFeedBoard);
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
      sources: ['play/puzzle-guest-carryover'],
    },
    carry
  ),
  training(
    {
      id: 'guest-puzzles',
      title: 'Keep playing after twenty rated puzzles',
      description:
        'Skip twenty rated puzzles as a guest, check for repeats and continue without signing in.',
      states: ['unplayed', 'skipped', 'next puzzle'],
      sources: [
        'play/puzzle-exhaust',
        'play/puzzle-limits-by-kind',
        'app-shell/puzzle-return',
      ],
    },
    keepPlaying
  ),
  training(
    {
      id: 'earlier-move',
      title: 'Look back during a puzzle',
      description:
        'Review the setup after a hinted move and return to the latest position.',
      states: ['hint', 'earlier position', 'guidance', 'latest'],
      sources: ['chess/puzzle-refusals', 'play/puzzle-refusals'],
    },
    lookBack
  )
);
