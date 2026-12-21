import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  DUE,
  DUE_LATER,
  PRACTICE_RECORDS,
  PracticeStory,
  type PracticeStoryArgs,
  savedLine,
} from './companion-analysis-story.example';
import { GameHistoryScreenView } from './game-history-screen-view';

const first = savedLine(['5', '4'], { practice: { white: DUE } });
const second = {
  ...first,
  before: PRACTICE_RECORDS[1]?.moves[2]?.before ?? '',
  practice: { white: { ...DUE, due: DUE.due + 60_000 } },
};
const later = savedLine(['5', '4'], { practice: { white: DUE_LATER } });

const meta = {
  id: 'screens-history-practice',
  component: GameHistoryScreenView,
  title: 'Screens/Space/History/Practice',
  render: (args) => <PracticeStory args={args} />,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['entries'] },
  },
  args: { entries: [[first], [second]], storage: 'ready' },
} satisfies Meta<PracticeStoryArgs>;
export default meta;
type Story = StoryObj<Omit<typeof meta, 'component'>>;

const pageOf = (canvasElement: HTMLElement) =>
  within(canvasElement.ownerDocument.body);

async function press(canvasElement: HTMLElement, ...testIds: string[]) {
  for (const testId of testIds)
    await userEvent.click(await pageOf(canvasElement).findByTestId(testId));
}

const OPEN = 'history-practice-open';
const START = 'history-practice-start';

/** Recalls the saved line's only move for the person's side. */
async function recallLine(canvasElement: HTMLElement) {
  await press(canvasElement, 'companion-analysis-legal');
  const choice = (
    await pageOf(canvasElement).findAllByTestId('companion-analysis-choice')
  ).find((item) => item.textContent === 'Column 6');
  if (choice === undefined) throw new Error('Column 6 is not legal');
  await userEvent.click(choice);
}

/** Exercises are due in two games: start with the oldest or choose the next game. */
export const Due: Story = {
  play: async ({ canvasElement }) => {
    await press(canvasElement, OPEN);
    await expect(
      await pageOf(canvasElement).findByText(/2 exercises due/)
    ).toBeVisible();
  },
};

/** One exercise is recalled and another game's exercise is still due. */
export const NextExercise: Story = {
  play: async ({ canvasElement }) => {
    await press(canvasElement, OPEN, START);
    await recallLine(canvasElement);
    await expect(
      await pageOf(canvasElement).findByTestId('history-practice-next')
    ).toBeVisible();
  },
};

/** The last due exercise is done: when the next one comes up. */
export const Finished: Story = {
  args: { entries: [[first]] },
  play: async ({ canvasElement }) => {
    await press(canvasElement, OPEN, START);
    await recallLine(canvasElement);
    await expect(
      await pageOf(canvasElement).findByTestId('history-practice-finished')
    ).toBeVisible();
  },
};

/** Nothing was ever saved to practice: how to schedule the first review. */
export const NothingSaved: Story = {
  args: { entries: [[]] },
  play: async ({ canvasElement }) => {
    await press(canvasElement, OPEN);
    await expect(
      await pageOf(canvasElement).findByText(/No exercises due/)
    ).toBeVisible();
  },
};

/** Everything saved has been reviewed for now. */
export const CaughtUp: Story = {
  args: { entries: [[later]] },
  play: async ({ canvasElement }) => {
    await press(canvasElement, OPEN);
    await expect(
      await pageOf(canvasElement).findByText(/All caught up/)
    ).toBeVisible();
  },
};

/** The practice list is still being read from this device. */
export const LoadingList: Story = {
  args: { storage: 'waiting' },
  play: async ({ canvasElement }) => {
    await press(canvasElement, OPEN);
    await expect(
      await pageOf(canvasElement).findByRole('dialog', {
        name: 'Practice saved lines',
      })
    ).toBeVisible();
  },
};

/** An exercise was started and its line is still being read. */
export const LoadingExercise: Story = {
  args: { entries: [[first]], storage: 'waiting-after-list' },
  play: async ({ canvasElement }) => {
    await press(canvasElement, OPEN, START);
    await expect(
      pageOf(canvasElement).queryByTestId(START)
    ).not.toBeInTheDocument();
  },
};

/** The device could not read the saved lines; reading can be tried again. */
export const Unreadable: Story = {
  args: { storage: 'unreadable' },
  play: async ({ canvasElement }) => {
    await press(canvasElement, OPEN);
    await expect(
      await pageOf(canvasElement).findByText(
        'Some saved lines couldn’t be read.'
      )
    ).toBeVisible();
  },
};

/** The due line no longer fits its game, so the list has to be read again. */
export const ExerciseUnavailable: Story = {
  args: { entries: [[{ ...first, before: 'connect-four:4:standard:33' }]] },
  play: async ({ canvasElement }) => {
    await press(canvasElement, OPEN, START);
    await expect(
      await pageOf(canvasElement).findByText('Refresh practice list')
    ).toBeVisible();
  },
};
