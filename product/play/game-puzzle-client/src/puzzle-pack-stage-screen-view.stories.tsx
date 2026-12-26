import { Action } from '@platform/ui-semantic-client/semantic-action';
import { StoryCountingPlayer } from '@product/puzzle-workspace-client/content-story.example';
import type { JSX } from '@solidjs/web';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { StoryAttemptControls } from './content-story.example';
import { PuzzlePackAttemptRestartConfirm } from './puzzle-pack-attempt-restart';
import {
  ATTEMPT_STORY_ARGS,
  ATTEMPT_STORY_PARAMETERS,
} from './puzzle-pack-attempt-story.example';
import {
  PuzzlePackStageScreenView,
  type PuzzlePackStageScreenViewProps,
} from './puzzle-pack-stage-screen-view';

function render(args: PuzzlePackStageScreenViewProps) {
  return (
    <PuzzlePackStageScreenView
      status={args.status}
      denial={args.denial}
      place={args.place}
      onOpen={args.onOpen}
      attempt={args.attempt}
      pack={args.pack}
      playtest={args.playtest}
      saving={args.saving}
      changeError={args.changeError}
      complete={args.complete}
      packComplete={args.packComplete}
      solvedBefore={args.solvedBefore}
      hintsUsed={args.hintsUsed}
      moveTarget={args.moveTarget}
      scorecard={args.scorecard}
      daily={args.daily}
      rulesChanged={args.rulesChanged}
      unopenable={args.unopenable}
      unreadable={args.unreadable}
      replay={args.replay}
      next={args.next}
      support={args.support}
      wayOn={args.wayOn}
      keptPositions={args.keptPositions}
      figures={args.figures}
      figuresPlacement={args.figuresPlacement}
      confirms={args.confirms}
      onRetryChange={args.onRetryChange}
      onNextPack={args.onNextPack}
      onReturnToLibrary={args.onReturnToLibrary}
      player={
        <StoryCountingPlayer
          count={args.complete ? 7 : 3}
          disabled={args.saving || args.rulesChanged}
        />
      }
      controls={<StoryAttemptControls disabled={args.saving} />}
    />
  );
}

const meta = {
  id: 'screens-puzzle-packs-stage',
  title: 'Screens/Space/Puzzle Practice/Puzzle Packs/Stage',
  component: PuzzlePackStageScreenView,
  tags: ['autodocs'],
  render,
  parameters: ATTEMPT_STORY_PARAMETERS,
  args: ATTEMPT_STORY_ARGS,
} satisfies Meta<typeof PuzzlePackStageScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Partway through a published puzzle: the board, its commands, one way on. */
export const InProgress: Story = {};

/** A two-step move advances the counter without passing the finish. */
export const TakeTwoSteps: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const advance = await canvas.findByRole('button', {
      name: 'Take two steps',
    });
    await userEvent.click(advance);
    await expect(
      await canvas.findByText('Current count: 5 of 7')
    ).toBeVisible();
    await expect(
      canvas
        .getByTestId('story-counting-player')
        .querySelector('[data-current="true"]')
    ).toHaveTextContent('5');
  },
};

/** A move is being saved; the board and its commands wait for it. */
export const Saving: Story = { args: { saving: true } };

/** A move was not saved; the earlier position is kept and retry is offered. */
export const ChangeFailed: Story = {
  args: {
    changeError:
      'The change was not saved. Your previous position is still kept. Try again.',
  },
};

/** The puzzle is solved: what comes next is the one filled command. */
export const Completed: Story = { args: { complete: true } };

/** A private playtest of the person's draft, on its board. */
export const Playtest: Story = { args: { playtest: true } };

/** A solved playtest: the way on leads back toward the builder. */
export const PlaytestSolved: Story = {
  args: { playtest: true, complete: true },
};

/** Published under rules this app version lacks: the attempt waits, kept. */
export const RulesChanged: Story = { args: { rulesChanged: true } };

/** The saved position cannot be opened: choose another or restart. */
export const Unopenable: Story = { args: { unopenable: true } };

/** The puzzle itself cannot be read: the way out is the library. */
export const Unreadable: Story = {
  args: { unopenable: true, unreadable: true },
};

/** The attempt asked for is still on its way. */
export const Loading: Story = { args: { status: 'loading' } };

/** What the attempt plays has not reached this device. */
export const Missing: Story = { args: { status: 'missing' } };

/** The attempt was removed: said plainly, with the way back. */
export const Gone: Story = { args: { status: 'gone' } };

/** Someone else's attempt: the denial replaces the board. */
export const Denied: Story = {
  args: {
    denial: {
      subject: 'permission',
      title: 'This attempt belongs to someone else',
      dataSet: { testid: 'permission-denial', reason: 'not_granted' },
    },
  },
};

/** Retrying a failed move asks to save it again. */
export const RetryChange: Story = {
  args: {
    changeError:
      'The change was not saved. Your previous position is still kept. Try again.',
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const alerts = within(canvasElement.ownerDocument.body);
    await expect(
      await canvas.findByTestId('content-position-save-status')
    ).toHaveTextContent(
      'Your previous position is still saved on this device.'
    );
    await userEvent.click(
      await alerts.findByRole('button', { name: /retry/i })
    );
    await expect(args.onRetryChange).toHaveBeenCalled();
  },
};

const PACK = { title: 'Counting basics', position: 2, total: 4 };

/** A pack puzzle partway: the stage is the same; the pack is behind Progress. */
export const PackInProgress: Story = { args: { pack: PACK } };

/** The same pack puzzle solved: its way on is the filled command. */
export const PackCompleted: Story = { args: { pack: PACK, complete: true } };

/**
 * A pack puzzle with the game's figures: its place in the pack on the header,
 * the figures in one line right above the board.
 */
export const PackWithFigures: Story = {
  args: {
    pack: { title: 'Dock', position: 4, total: 12 },
    figures: [
      { key: 'moves', label: 'Moves', value: '12' },
      { key: 'pushes', label: 'Pushes', value: '3' },
    ],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('puzzle-attempt-position')
    ).toHaveTextContent('4 of 12');
    await expect(
      await canvas.findByTestId('puzzle-attempt-status-figures')
    ).toHaveTextContent('12 moves, 3 pushes');
  },
};

function StoryNextPuzzle(): JSX.Element {
  return (
    <Action
      purpose="primary"
      task="next-puzzle"
      label="Next puzzle"
      name="Next puzzle: Count to nine"
      run={fn()}
      dataSet={{ testid: 'content-board-next-puzzle' }}
    />
  );
}

/** A pack puzzle solved with more left: Next puzzle leads, Progress beside it. */
export const PackNextPuzzle: Story = {
  args: { pack: PACK, complete: true },
  render: (args) => render({ ...args, next: <StoryNextPuzzle /> }),
};

/** Today's puzzle in the fewest moves there are, without a hint: a perfect solve, ready to share. */
export const DailyPerfect: Story = {
  args: {
    pack: PACK,
    complete: true,
    moveTarget: { moves: 5, optimalMoves: 5 },
    scorecard: {
      moves: { now: 5, best: 5 },
      time: { now: 72_000, best: 58_000 },
      leastMoves: 5,
    },
    daily: { line: 'Daily puzzle No. 22 · 5 days in a row', onShare: fn() },
  },
  render: (args) => render({ ...args, next: <StoryNextPuzzle /> }),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Perfect!')).toBeVisible();
    await userEvent.click(await canvas.findByTestId('puzzle-solved-share'));
    await expect(args.daily?.onShare).toHaveBeenCalled();
  },
};

/** An earlier day, solved in more moves than needed, while the result is still being saved. */
export const DailyPractice: Story = {
  args: {
    pack: PACK,
    complete: true,
    moveTarget: { moves: 8, optimalMoves: 5 },
    scorecard: {
      moves: { now: 8, best: null },
      time: { now: null, best: null },
      leastMoves: 5,
    },
    daily: { line: 'Daily puzzle No. 9 · Practice', onShare: undefined },
  },
  render: (args) => render({ ...args, next: <StoryNextPuzzle /> }),
};

/** The pack's last unfinished puzzle solved: celebrated, and choosing the next pack leads. */
export const PackFinished: Story = {
  args: {
    pack: { ...PACK, position: 4 },
    complete: true,
    packComplete: true,
  },
};

/** Restart asks first: a new attempt starts, the earlier one stays saved. */
export const ConfirmRestart: Story = {
  render: (args) =>
    render({
      ...args,
      confirms: (
        <PuzzlePackAttemptRestartConfirm
          tools={{
            asking: () => true,
            close: fn(),
            restart: fn(async () => undefined),
            open: fn(),
          }}
        />
      ),
    }),
};

/** The restart did not happen: the kept position is named, and it can be tried again. */
export const RestartFailed: Story = {
  render: (args) =>
    render({
      ...args,
      confirms: (
        <PuzzlePackAttemptRestartConfirm
          tools={{
            asking: () => true,
            close: fn(),
            restart: fn(() => Promise.reject(new Error('offline'))),
            open: fn(),
          }}
        />
      ),
    }),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByTestId('content-restart-confirm'));
    await expect(
      await page.findByText("Couldn't restart this puzzle")
    ).toBeVisible();
    await expect(page.queryByText('offline')).toBeNull();
  },
};

/** The one control onward opens where the attempt stands. */
export const OpenProgress: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('content-open-progress'));
    await expect(args.onOpen).toHaveBeenCalledWith({ screen: 'progress' });
  },
};
