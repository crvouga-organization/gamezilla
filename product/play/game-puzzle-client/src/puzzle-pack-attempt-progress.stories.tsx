import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { ContentPositionConfirm } from './content-kept-positions';
import { StoryKeptPositions } from './content-story.example';
import {
  ATTEMPT_STORY_ARGS,
  ATTEMPT_STORY_PARAMETERS,
  StoryPackActions,
} from './puzzle-pack-attempt-story.example';
import {
  PuzzlePackStageScreenView,
  type PuzzlePackStageScreenViewProps,
} from './puzzle-pack-stage-screen-view';
import { storyBookmarks } from './puzzle-packs-library-story.example';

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
      rulesChanged={args.rulesChanged}
      unopenable={args.unopenable}
      unreadable={args.unreadable}
      player={args.player}
      controls={args.controls}
      replay={args.replay}
      next={args.next}
      support={args.support}
      figures={args.figures}
      figuresPlacement={args.figuresPlacement}
      confirms={args.confirms}
      onRetryChange={args.onRetryChange}
      onNextPack={args.onNextPack}
      onReturnToLibrary={args.onReturnToLibrary}
      wayOn={args.wayOn}
      keptPositions={<StoryKeptPositions />}
      bookmarks={args.bookmarks}
    />
  );
}

const meta = {
  id: 'screens-puzzle-packs-stage-progress',
  title: 'Screens/Space/Puzzle Practice/Puzzle Packs/Stage progress',
  component: PuzzlePackStageScreenView,
  render,
  parameters: ATTEMPT_STORY_PARAMETERS,
  args: {
    ...ATTEMPT_STORY_ARGS,
    place: { screen: 'progress' },
    figures: [{ key: 'remaining', label: 'Steps left', value: '4' }],
  },
} satisfies Meta<typeof PuzzlePackStageScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

const SOLVED_FIGURES = [
  { key: 'remaining', label: 'Steps left', value: '0' },
] as const;

/** Partway through a puzzle on its own: its figures, the save, its kept positions. */
export const InProgress: Story = {};

/** A move is still being saved. */
export const Saving: Story = { args: { saving: true } };

/** A move was not saved: the retry is offered here too. */
export const ChangeFailed: Story = {
  args: {
    changeError:
      'The change was not saved. Your previous position is still kept. Try again.',
  },
};

/** A puzzle on its own, solved: the completion is saved and More puzzles leads on. */
export const Completed: Story = {
  args: { complete: true, figures: SOLVED_FIGURES },
};

/** Solved before, then played away from solved: said quietly. */
export const SolvedBefore: Story = { args: { solvedBefore: true } };

/** A private playtest: it counts toward nothing, and leads back to its builder. */
export const Playtest: Story = {
  args: { playtest: true },
  render: (args) =>
    render({
      ...args,
      wayOn: <StoryPackActions overview="Return to builder" />,
    }),
};

/** A solved playtest sends the author back to validate and publish. */
export const PlaytestSolved: Story = {
  ...Playtest,
  args: { playtest: true, complete: true, figures: SOLVED_FIGURES },
};

const PACK = {
  title: 'Counting basics',
  position: 2,
  total: 4,
  solved: 1,
  segments: ['done', 'current', 'open', 'open'],
} as const;

/** A pack puzzle partway: its place in the pack, each puzzle solved, this one or not yet, and the pack's overview. */
export const PackInProgress: Story = {
  args: { pack: PACK },
  render: (args) => render({ ...args, wayOn: <StoryPackActions /> }),
};

/** The same pack puzzle solved: its next puzzle is the filled command. */
export const PackCompleted: Story = {
  args: {
    pack: { ...PACK, solved: 2, segments: ['done', 'done', 'open', 'open'] },
    complete: true,
    figures: SOLVED_FIGURES,
  },
  render: (args) =>
    render({
      ...args,
      wayOn: <StoryPackActions next={{ title: 'Count to nine', open: fn() }} />,
    }),
};

const LONG_PACK = {
  title: 'Dock',
  position: 14,
  total: 32,
  solved: 11,
  segments: Array.from({ length: 32 }, (_, index) =>
    index === 13 ? 'current' : index < 11 || index === 20 ? 'done' : 'open'
  ),
} as const;

/** A long pack played out of order: the bar still shows each puzzle and where this one sits. */
export const LongPack: Story = {
  args: { pack: LONG_PACK },
  render: (args) => render({ ...args, wayOn: <StoryPackActions /> }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('puzzle-attempt-pack-solved')
    ).toHaveTextContent('11 of 32 solved');
  },
};

/** A solved puzzle on its own leads back to the puzzles to choose another. */
export const MorePuzzles: Story = {
  args: { complete: true, figures: SOLVED_FIGURES },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('content-more-puzzles'));
    await expect(args.onReturnToLibrary).toHaveBeenCalled();
  },
};

/** Published under rules this app version lacks: said here too. */
export const RulesChanged: Story = { args: { rulesChanged: true } };

/** Retrying a failed move asks to save it again. */
export const RetryChange: Story = {
  ...ChangeFailed,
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

/** Continuing from another kept position asks first; the others stay saved. */
export const ConfirmContinuation: Story = {
  render: (args) =>
    render({
      ...args,
      confirms: (
        <ContentPositionConfirm
          choice={{
            visible: () => true,
            close: fn(),
            choose: fn(async () => undefined),
          }}
        />
      ),
    }),
};

/** A bookmarked puzzle: the bookmark can be taken off again. */
export const Bookmarked: Story = {
  args: {
    bookmarks: storyBookmarks({ saved: [ATTEMPT_STORY_ARGS.attempt.id] }),
  },
};

/** The device could not keep the bookmark: said over the button that tries again. */
export const BookmarkNotSaved: Story = {
  args: {
    bookmarks: storyBookmarks({ refused: ATTEMPT_STORY_ARGS.attempt.id }),
  },
};

/** The device could not read its bookmarks: a retry stands in for the button. */
export const BookmarksUnreadable: Story = {
  args: { bookmarks: storyBookmarks({ loadFailed: true }) },
};
