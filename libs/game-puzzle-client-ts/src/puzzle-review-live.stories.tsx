import { PuzzleReviewAttr } from '@libs/game-puzzle-shared-ts/puzzle-review-selection';
import type { Kv } from '@pkgs/kv-root-shared-ts/interface';
import type { GameStudyProps } from '@pkgs/turn-game-shared-ts/game-presentation';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import type { StoryTables } from './content-story-engine.example';
import { PuzzleReviewScreen } from './puzzle-review-screen';
import {
  brokenKv,
  STORY_PUZZLES,
  StoryPuzzleTraining,
  trainingTables,
} from './puzzle-story-training.example';

type ReviewStoryProps = {
  readonly solveIdx: number;
  readonly kv?: (() => Kv) | undefined;
  readonly tables?: StoryTables | undefined;
};

function StoryStudy(props: GameStudyProps) {
  return (
    <Section purpose="actions">
      <Action
        scope="item"
        purpose="primary"
        label="Finish the line"
        run={() => {
          props.exercises?.[0]?.onSolved?.();
          props.onExit();
        }}
      />
    </Section>
  );
}

const [TRAP] = STORY_PUZZLES;

const unreadableTables: StoryTables = {
  ...trainingTables(),
  chess_puzzles: () => [{ ...TRAP, moves: 'h1h9 a1a9' }],
};

function ReviewStory(props: ReviewStoryProps) {
  return (
    <StoryPuzzleTraining
      tables={props.tables ?? trainingTables()}
      kv={props.kv}
      client={{ Study: StoryStudy }}
      state={{
        ...PuzzleReviewAttr.selectedReviewPuzzleId(TRAP.id),
        ...PuzzleReviewAttr.selectedReviewSolveIdx(props.solveIdx),
      }}
    >
      {() => <PuzzleReviewScreen />}
    </StoryPuzzleTraining>
  );
}

const meta = {
  id: 'screens-puzzles-review-session',
  title: 'Screens/Space/Puzzles/Review session',
  component: PuzzleReviewScreen,
  render: (args) => (
    <ReviewStory solveIdx={args.solveIdx} kv={args.kv} tables={args.tables} />
  ),
  parameters: {
    appRouter: true,
    appViewport: true,
    controls: { disable: true },
  },
  args: { solveIdx: 1 },
} satisfies Meta<ReviewStoryProps>;
export default meta;
type Story = StoryObj<Omit<typeof meta, 'component'>>;

/** The start of a missed puzzle: predict the move, save it or practice again. */
export const AtTheStart: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('button', { name: 'Save puzzle' })
    ).toBeEnabled();
  },
};

/** The end of the line: what made the last move work. */
export const AtTheEnd: Story = { args: { solveIdx: 6 } };

/** A saved puzzle whose line this app cannot play. */
export const UnreadableLine: Story = {
  args: { tables: unreadableTables },
};

/** Practiced again, but the device could not keep it: the retry is offered. */
export const PracticeNotSaved: Story = {
  args: { kv: brokenKv },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Practice again' })
    );
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Finish the line' })
    );
    const page = within(canvasElement.ownerDocument.body);
    let openedMore = false;
    if (!canvas.queryByRole('button', { name: 'Retry save' })) {
      const more = canvas.queryByRole('button', { name: 'More' });
      if (more !== null) {
        await userEvent.click(more);
        openedMore = true;
      }
    }
    await page.findByRole('button', { name: 'Retry save' });
    await expect(
      await page.findByText('Practice not saved. Retry')
    ).toBeVisible();
    if (openedMore) await userEvent.keyboard('{Escape}');
  },
};
