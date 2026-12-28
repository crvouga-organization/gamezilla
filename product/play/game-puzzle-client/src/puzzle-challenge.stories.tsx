import { present } from '@platform/assert-shared/present';
import type { Kv } from '@platform/kv-shared/interface';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import type { StoryTables } from './content-story-engine.example';
import type { PuzzleChallengeMode } from './puzzle-challenge';
import { PuzzleChallengeScreen } from './puzzle-challenge-screen';
import {
  brokenKv,
  createStorySolver,
  puzzleChallengeKv,
  puzzleModeTables,
  STORY_PUZZLES,
  StoryPuzzleModes,
} from './puzzle-modes-story.example';

type PuzzleChallengeStoryProps = {
  readonly mode: PuzzleChallengeMode;
  readonly role?: 'host' | 'guest';
  readonly tables: StoryTables;
  readonly kv?: (() => Kv) | undefined;
  readonly onExit: () => void;
};

const solver = createStorySolver();

const meta = {
  id: 'screens-puzzle-challenges',
  title: 'Screens/Space/Puzzle Challenges',
  component: PuzzleChallengeScreen,
  render: (args) => (
    <StoryPuzzleModes
      role={args.role}
      tables={args.tables}
      kv={args.kv}
      client={{ Board: solver.Board }}
    >
      {() => <PuzzleChallengeScreen mode={args.mode} onExit={args.onExit} />}
    </StoryPuzzleModes>
  ),
  parameters: {
    appRouter: true,
    appViewport: true,
    controls: { disable: true },
  },
  args: { mode: 'sprint', tables: puzzleModeTables(), onExit: fn() },
} satisfies Meta<PuzzleChallengeStoryProps>;
export default meta;
type Story = StoryObj<Omit<typeof meta, 'component'>>;

type Page = { readonly press: (name: string | RegExp) => Promise<void> };

function pageOf(canvasElement: HTMLElement): Page {
  const canvas = within(canvasElement);
  return {
    press: async (name) => {
      await userEvent.click(
        await canvas.findByRole('button', { name }, { timeout: 5000 })
      );
    },
  };
}

async function expectProgressToFit(canvasElement: HTMLElement, label: string) {
  const progress = await within(canvasElement).findByText(label);
  const row = present(
    progress.closest('[data-component="PuzzleInfo"]'),
    'Puzzle progress row'
  );
  await expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
}

/** Before the first sprint: the rules, the puzzles ready, and no runs yet. */
export const FirstSprint: Story = {};

export const Spectator: Story = {
  args: { role: 'guest' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Waiting for the host')).toBeVisible();
    await expect(canvas.queryByTestId('puzzle-challenge-rules')).toBeNull();
  },
};

/** The person's played puzzles are still being read. */
export const ReadingPuzzles: Story = {
  args: { tables: { chess_puzzle_rating_events: () => null } },
};

/** No rated puzzle on this device yet: what to do first. */
export const NoPuzzlesYet: Story = { args: { tables: puzzleModeTables([]) } };

/** This device cannot keep scores: the sprint can still be played. */
export const StorageUnavailable: Story = {
  args: { kv: brokenKv },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText(
        'Run history unavailable on this device.'
      )
    ).toBeVisible();
  },
};

const [TRAP, NET, LAST_MOVE] = STORY_PUZZLES;

const earlierRuns = () =>
  puzzleChallengeKv(
    'sprint',
    [
      {
        hoursAgo: 2,
        solved: 9,
        wrong: 1,
        skipped: 1,
        elapsedMs: 60_000,
        missed: [TRAP, NET],
      },
      {
        hoursAgo: 26,
        solved: 7,
        wrong: 2,
        skipped: 0,
        elapsedMs: 60_000,
        missed: [TRAP, NET],
      },
      { hoursAgo: 50, solved: 4, wrong: 1, skipped: 0, elapsedMs: 48_000 },
    ],
    9
  );

/** Earlier sprints opened: recent bests, themes to practice, and each run. */
export const RunHistory: Story = {
  args: { kv: earlierRuns },
  play: async ({ canvasElement }) => {
    await pageOf(canvasElement).press(/Run history/);
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('puzzle-run-recent-bests')
    ).toBeVisible();
    await expect(
      canvas.getByText('Missed puzzles unavailable on this device')
    ).toBeVisible();
  },
};

/** The clock runs: solve the line on the board, or skip it. */
export const Playing: Story = {
  play: async ({ canvasElement }) => {
    await pageOf(canvasElement).press('Start 60-second sprint');
    await expectProgressToFit(
      canvasElement,
      'Unrated · Puzzle 1 of 3 · 0 solved'
    );
    const canvas = within(canvasElement);
    const skip = await canvas.findByRole('button', { name: 'Skip puzzle' });
    const end = await canvas.findByRole('button', { name: 'End sprint' });
    const controls = present(
      end.closest('[data-game-slot="controls"]'),
      'Puzzle challenge commands'
    ).getBoundingClientRect();
    for (const button of [skip, end]) {
      await expect(button).toBeVisible();
      const bounds = button.getBoundingClientRect();
      await expect(bounds.top).toBeGreaterThanOrEqual(controls.top - 1);
      await expect(bounds.bottom).toBeLessThanOrEqual(controls.bottom + 1);
    }
  },
};

/** Every puzzle played: the score, and the two missed puzzles to go over. */
export const Results: Story = {
  play: async ({ canvasElement }) => {
    const page = pageOf(canvasElement);
    await page.press('Start 60-second sprint');
    await page.press('Skip puzzle');
    await solver.play('e1d1');
    await solver.play('c3d5');
    await expect(
      await within(canvasElement).findByText('Sprint complete')
    ).toBeVisible();
  },
};

const BROKEN_REPLY = { ...TRAP, moves: 'g7g6 f3e5 h1h9 c4f7' };

/** One puzzle's line broke off after a right move: it is left out of the count. */
export const ResultsWithUnavailablePuzzle: Story = {
  args: { tables: puzzleModeTables([BROKEN_REPLY, LAST_MOVE]) },
  play: async ({ canvasElement }) => {
    await pageOf(canvasElement).press('Start 60-second sprint');
    await solver.play('f3e5');
    await expectProgressToFit(
      canvasElement,
      'Puzzle unavailable · Puzzle 2 of 2 · 0 solved'
    );
    await solver.play('c3d5');
    await expect(
      await within(canvasElement).findByText('Unavailable puzzles excluded: 1')
    ).toBeVisible();
  },
};

/** Going over a missed puzzle from the results, one at a time. */
export const ReviewMisses: Story = {
  play: async (context) => {
    await Results.play?.(context);
    await pageOf(context.canvasElement).press('Review missed puzzles');
    await expect(
      await within(context.canvasElement).findByRole('button', {
        name: 'Next missed puzzle',
      })
    ).toBeEnabled();
  },
};

/** The missed puzzles again, untimed: the results leave the score alone. */
export const PracticeResults: Story = {
  args: { kv: earlierRuns },
  play: async ({ canvasElement }) => {
    const page = pageOf(canvasElement);
    const canvas = within(canvasElement);
    await page.press(/Run history/);
    await userEvent.click(
      await canvas.findByTestId('puzzle-practice-theme-mate')
    );
    await page.press('End practice');
    await expect(await canvas.findByText('Practice ended early')).toBeVisible();
  },
};

/** Before a survival run: one wrong move will end the streak. */
export const FirstSurvival: Story = { args: { mode: 'survival' } };

/** A survival streak under way: the streak and the puzzle's number. */
export const SurvivalPlaying: Story = {
  args: { mode: 'survival', tables: puzzleModeTables([LAST_MOVE, NET]) },
  play: async ({ canvasElement }) => {
    const page = pageOf(canvasElement);
    await page.press('Start survival');
    await solver.play('c3d5');
    await expect(
      await within(canvasElement).findByText(/Streak 1/)
    ).toBeVisible();
  },
};

/** A wrong move ended the streak: the missed puzzle can be tried again. */
export const SurvivalOver: Story = {
  args: { mode: 'survival' },
  play: async ({ canvasElement }) => {
    const page = pageOf(canvasElement);
    await page.press('Start survival');
    await solver.play('c3d5');
    await expect(
      await within(canvasElement).findByRole('button', {
        name: 'Retry missed puzzle',
      })
    ).toBeVisible();
  },
};

/** Trying the missed puzzle again: the streak stays as it was. */
export const SurvivalRetry: Story = {
  args: { mode: 'survival' },
  play: async (context) => {
    await SurvivalOver.play?.(context);
    await pageOf(context.canvasElement).press('Retry missed puzzle');
    await expect(
      await within(context.canvasElement).findByRole('button', {
        name: 'End retry',
      })
    ).toBeVisible();
  },
};

/** A streak over with one puzzle left out because its line broke off. */
export const SurvivalWithUnavailablePuzzle: Story = {
  args: {
    mode: 'survival',
    tables: puzzleModeTables([BROKEN_REPLY, LAST_MOVE]),
  },
  play: async ({ canvasElement }) => {
    await pageOf(canvasElement).press('Start survival');
    await solver.play('f3e5');
    await solver.play('c3d5');
    await expect(
      await within(canvasElement).findByText('Unavailable puzzles excluded: 1')
    ).toBeVisible();
  },
};
