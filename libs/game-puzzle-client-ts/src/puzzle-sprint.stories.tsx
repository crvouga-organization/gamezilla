import type { Kv } from '@pkgs/kv-root-shared-ts/interface';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import type { StoryTables } from './content-story-engine.example';
import { STORY_ME } from './content-story-engine.example';
import type { SprintMode } from './puzzle-sprint';
import { PuzzleSprint } from './puzzle-sprint-view';
import {
  brokenKv,
  STORY_PUZZLES,
  StoryPuzzleTraining,
  trainingKv,
  trainingTables,
} from './puzzle-story-training.example';

type SprintStoryProps = {
  readonly mode: SprintMode;
  readonly tables: StoryTables;
  readonly kv?: Kv | undefined;
  readonly onExit: () => void;
};

function SprintStory(props: SprintStoryProps) {
  return (
    <StoryPuzzleTraining tables={props.tables} kv={props.kv}>
      {() => (
        <PuzzleSprint
          mode={props.mode}
          owner={STORY_ME}
          onExit={props.onExit}
        />
      )}
    </StoryPuzzleTraining>
  );
}

const meta = {
  id: 'screens-puzzles-sprint',
  title: 'Screens/Space/Puzzles/Sprint',
  component: PuzzleSprint,
  render: (args) => (
    <SprintStory
      mode={args.mode}
      tables={args.tables}
      kv={args.kv}
      onExit={args.onExit}
    />
  ),
  parameters: {
    appRouter: true,
    appViewport: true,
    controls: { disable: true },
  },
  args: { mode: 'timed', tables: trainingTables(), onExit: fn() },
} satisfies Meta<SprintStoryProps>;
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

/** Before the first sprint: the rules, the puzzles ready, and no runs yet. */
export const FirstSprint: Story = {};

/** The person's played puzzles are still being read. */
export const ReadingPuzzles: Story = {
  args: { tables: { chess_puzzle_rating_events: () => null } },
};

/** No rated puzzle on this device yet: what to do first. */
export const NoPuzzlesYet: Story = { args: { tables: trainingTables([]) } };

/** This device cannot keep scores: the sprint can still be played. */
export const StorageUnavailable: Story = {
  args: { kv: brokenKv() },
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
  trainingKv(
    'timed',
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

function renderEarlierRuns(args: SprintStoryProps) {
  return (
    <SprintStory
      mode={args.mode}
      tables={args.tables}
      kv={earlierRuns()}
      onExit={args.onExit}
    />
  );
}

/** Earlier sprints opened: recent bests, themes to practice, and each run. */
export const RunHistory: Story = {
  render: renderEarlierRuns,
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
    await expect(
      await within(canvasElement).findByRole('button', { name: 'Skip puzzle' })
    ).toBeVisible();
  },
};

/** Every puzzle played: the score, and the two missed puzzles to go over. */
export const Results: Story = {
  play: async ({ canvasElement }) => {
    const page = pageOf(canvasElement);
    await page.press('Start 60-second sprint');
    await page.press('Skip puzzle');
    await page.press('Play Kxd1');
    await page.press('Play Nd5#');
    await expect(
      await within(canvasElement).findByText('Sprint complete')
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
  render: renderEarlierRuns,
  play: async ({ canvasElement }) => {
    const page = pageOf(canvasElement);
    await page.press(/Run history/);
    const misses = await within(canvasElement).findAllByRole('button', {
      name: /^Practice misses/,
    });
    for (const first of misses.slice(0, 1)) await userEvent.click(first);
    await page.press('End practice');
    await expect(
      await within(canvasElement).findByText('Practice ended early')
    ).toBeVisible();
  },
};

/** Before a survival run: one wrong move will end the streak. */
export const FirstSurvival: Story = { args: { mode: 'survival' } };

/** A survival streak under way: the streak and the puzzle's number. */
export const SurvivalPlaying: Story = {
  args: { mode: 'survival', tables: trainingTables([LAST_MOVE, NET]) },
  play: async ({ canvasElement }) => {
    const page = pageOf(canvasElement);
    await page.press('Start survival');
    await page.press('Play Nd5#');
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
    await page.press('Play Nd5');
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
