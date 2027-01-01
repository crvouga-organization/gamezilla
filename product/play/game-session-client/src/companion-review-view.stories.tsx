import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  AnalysisStory,
  type AnalysisStoryArgs,
  DUE,
  DUE_LATER,
  savedLine,
  WideBoardAnalysisStory,
} from './companion-analysis-story.example';
import { CompanionReviewPanel } from './companion-review-view';
import { inputWithin } from './story-field.example';
import { LONG_GAME, LONGEST_LINE } from './wide-board-story.example';

const meta = {
  id: 'screens-history-review',
  title: 'Screens/Space/History/Companion review',
  component: CompanionReviewPanel,
  render: (args) => <AnalysisStory args={args} />,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['entries'] },
  },
  args: {
    ply: 3,
    report: false,
    read: 7,
    failed: false,
    entries: [],
    storage: 'ready',
    replies: true,
    onRetry: fn(),
  },
} satisfies Meta<AnalysisStoryArgs>;
export default meta;
type Story = StoryObj<Omit<typeof meta, 'component'>>;

const pageOf = (canvasElement: HTMLElement) =>
  within(canvasElement.ownerDocument.body);

async function press(canvasElement: HTMLElement, ...testIds: string[]) {
  const page = pageOf(canvasElement);
  for (const testId of testIds)
    await userEvent.click(await page.findByTestId(testId));
}

const OPEN = 'companion-analysis-open';

async function playMoves(canvasElement: HTMLElement, labels: string[]) {
  const page = pageOf(canvasElement);
  for (const label of labels) {
    await press(canvasElement, 'companion-analysis-legal');
    const choices = await page.findAllByTestId('companion-analysis-choice');
    const choice = choices.find((item) => item.textContent === label);
    if (choice === undefined) throw new Error(`${label} is not legal`);
    await userEvent.click(choice);
  }
}

/** The companion's report on the whole game, over the replay. */
export const Report: Story = {
  args: { ply: 7, report: true },
  play: async ({ canvasElement }) => {
    await expect(
      await pageOf(canvasElement).findByTestId('companion-review-start')
    ).toBeVisible();
  },
};

/** The companion on one move: what it was worth and that a better one existed. */
export const ReviewedMove: Story = {};

/** The better move, shown on the board in place of the one played. */
export const BetterMove: Story = {
  play: async ({ canvasElement }) => {
    await press(canvasElement, 'companion-review-best');
    await expect(
      await within(canvasElement).findByText(/Column 6 was stronger/)
    ).toBeVisible();
  },
};

/** The companion is still reading the move on the board. */
export const StillReading: Story = { args: { read: 2 } };

/** The analysis stopped: the replay still works and the analysis can be tried again. */
export const ReviewFailed: Story = {
  args: { failed: true },
  play: async ({ canvasElement, args }) => {
    await press(canvasElement, 'companion-review-retry');
    await expect(args.onRetry).toHaveBeenCalled();
  },
};

/** The analysis board at the reviewed move, with a suggestion and why it is better. */
export const AnalyzeSuggestion: Story = {
  args: { ply: 2 },
  play: async ({ canvasElement }) => {
    await press(canvasElement, OPEN, 'companion-analysis-suggest');
    await expect(
      await pageOf(canvasElement).findByTestId('companion-analysis-reason')
    ).toHaveTextContent('two open ends');
  },
};

/** The companion has nothing to suggest after the person's own move. */
export const AnalyzeNoSuggestion: Story = {
  args: { ply: 2 },
  play: async ({ canvasElement }) => {
    await press(canvasElement, OPEN);
    await playMoves(canvasElement, ['Column 1']);
    await press(canvasElement, 'companion-analysis-suggest');
    await expect(
      await pageOf(canvasElement).findByText('No suggestion available.')
    ).toBeVisible();
  },
};

/** Two replies were tried at the same move; the line steps back and forward. */
export const AnalyzeBranches: Story = {
  args: { ply: 2 },
  play: async ({ canvasElement }) => {
    await press(canvasElement, OPEN);
    await playMoves(canvasElement, ['Column 6', 'Column 5']);
    await press(canvasElement, 'companion-analysis-undo');
    await playMoves(canvasElement, ['Column 7']);
    await press(
      canvasElement,
      'companion-analysis-undo',
      'companion-analysis-flip'
    );
    const page = pageOf(canvasElement);
    await expect(
      await page.findAllByTestId('companion-analysis-reply')
    ).toHaveLength(2);
    await expect(
      page.getByTestId('companion-analysis-flip')
    ).toHaveAccessibleName('Restore view · Yellow diamond facing you');
    await expect(page.getByTestId('companion-analysis-turn')).toHaveTextContent(
      'Yellow diamond to move'
    );
  },
};

/** The tried line ends the game, and the analysis says how. */
export const AnalyzeEnding: Story = {
  args: { ply: 2 },
  play: async ({ canvasElement }) => {
    await press(canvasElement, OPEN);
    await playMoves(canvasElement, [
      'Column 5',
      'Column 1',
      'Column 6',
      'Column 1',
      'Column 7',
    ]);
    await expect(
      await pageOf(canvasElement).findByTestId('companion-analysis-ending')
    ).toHaveTextContent('Four in a row.');
  },
};

/** A wide board has more legal moves than one page of them. */
export const AnalyzeManyMoves: Story = {
  args: { ply: 2 },
  render: (args) => <WideBoardAnalysisStory args={args} />,
  play: async ({ canvasElement }) => {
    await press(canvasElement, OPEN, 'companion-analysis-legal');
    await expect(
      await pageOf(canvasElement).findByText('More moves')
    ).toBeVisible();
  },
};

/** Playing the position out against the computer, which has just answered. */
export const PlayComputer: Story = {
  args: { ply: 2 },
  play: async ({ canvasElement }) => {
    const page = pageOf(canvasElement);
    await press(canvasElement, OPEN, 'companion-opponent-start');
    await playMoves(canvasElement, ['Column 5']);
    await expect(await page.findByText('Computer thinking…')).toBeVisible();
    canvasElement.dispatchEvent(
      new CustomEvent('advance-story-time', { detail: 400 })
    );
    await expect(await page.findByText(/Practicing as Red/)).toBeVisible();
  },
};

/** The computer has no answer here; the person can carry on by hand. */
export const ComputerHasNoReply: Story = {
  args: { ply: 2, replies: false },
  play: async ({ canvasElement }) => {
    await press(canvasElement, OPEN, 'companion-opponent-start');
    await playMoves(canvasElement, ['Column 5']);
    canvasElement.dispatchEvent(
      new CustomEvent('advance-story-time', { detail: 400 })
    );
    await expect(
      await pageOf(canvasElement).findByText(/No computer reply/)
    ).toBeVisible();
  },
};

const LONG_LINE = savedLine(['4', '1', '5', '6', '2', '0', '1', '3'], {
  practice: { white: DUE, black: DUE_LATER },
  notes: { 0: 'Take the middle first.', 3: 'Now both ends are open.' },
});
const SHORT_LINE = savedLine(['5', '4']);

/** Lines saved on this device: one opened out, and one asked about before it is removed. */
export const SavedLines: Story = {
  args: { ply: 2, entries: [LONG_LINE, SHORT_LINE] },
  play: async ({ canvasElement }) => {
    const page = pageOf(canvasElement);
    await press(
      canvasElement,
      OPEN,
      'companion-line-saved',
      'companion-line-expand'
    );
    const remove = await page.findAllByTestId('companion-line-remove');
    await userEvent.click(remove[1] ?? canvasElement);
    await expect(
      await page.findByTestId('companion-line-confirm')
    ).toBeVisible();
    await expect(page.getByTestId('companion-line-moves')).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Notebook' })).toBeVisible();
  },
};

/** No saved line has the moves or words searched for. */
export const SavedLinesSearchEmpty: Story = {
  args: { ply: 2, entries: [LONG_LINE, SHORT_LINE] },
  play: async ({ canvasElement }) => {
    const page = pageOf(canvasElement);
    await press(canvasElement, OPEN, 'companion-line-saved');
    await userEvent.type(
      inputWithin(await page.findByTestId('companion-line-search')),
      'diagonal'
    );
    await expect(
      await page.findByTestId('companion-line-search-empty')
    ).toBeVisible();
    await press(canvasElement, 'companion-line-saved-close');
    await expect(page.queryByTestId('companion-line-search')).toBeNull();
    await press(canvasElement, 'companion-line-saved');
    await expect(
      inputWithin(await page.findByTestId('companion-line-search'))
    ).toHaveValue('diagonal');
  },
};

/** A saved line is on the board with its private note and its review dates. */
export const SavedLineOpen: Story = {
  args: { ply: 2, entries: [LONG_LINE] },
  play: async ({ canvasElement }) => {
    const page = pageOf(canvasElement);
    await press(
      canvasElement,
      OPEN,
      'companion-line-saved',
      'companion-line-restore',
      'companion-line-saved',
      'companion-note-next'
    );
    await expect(await page.findByTestId('companion-note-text')).toBeVisible();
    await expect(page.getByTestId('companion-line-progress')).toBeVisible();
    await expect(page.queryByRole('dialog', { name: 'Notebook' })).toBeNull();
  },
};

/** Writing a private note about the position on the board. */
export const EditNote: Story = {
  args: { ply: 2 },
  play: async ({ canvasElement }) => {
    const page = pageOf(canvasElement);
    await press(canvasElement, OPEN);
    await playMoves(canvasElement, ['Column 6']);
    await press(
      canvasElement,
      'companion-line-save',
      'companion-line-saved',
      'companion-note-edit'
    );
    await userEvent.type(
      await page.findByTestId('companion-note-input'),
      'Leaves both ends open.'
    );
    await expect(page.getByTestId('companion-note-save')).toBeEnabled();
  },
};

/** Saved lines from an older version of the game can be neither opened nor practiced. */
export const SavedLineOutdated: Story = {
  args: {
    ply: 2,
    entries: [
      { ...LONG_LINE, before: 'connect-four:4:standard:33', notes: {} },
    ],
  },
  play: async ({ canvasElement }) => {
    const page = pageOf(canvasElement);
    await press(canvasElement, OPEN, 'companion-practice-due');
    await expect(
      await page.findByText(/Couldn’t replay these exercises/)
    ).toBeVisible();
    await press(canvasElement, 'companion-line-saved');
    await expect(
      await page.findByText(/no longer matches the game/)
    ).toBeVisible();
  },
};

/** This device's saved lines cannot be read; reading can be tried again. */
export const NotebookUnreadable: Story = {
  args: { ply: 2, storage: 'unreadable' },
  play: async ({ canvasElement }) => {
    await press(canvasElement, OPEN);
    await expect(
      await pageOf(canvasElement).findByText(/Couldn’t read saved lines/)
    ).toBeVisible();
  },
};

/** The device did not keep a line; the line is still on the board to save again. */
export const NotebookNotSaved: Story = {
  args: { ply: 2, storage: 'read-only' },
  play: async ({ canvasElement }) => {
    await press(canvasElement, OPEN);
    await playMoves(canvasElement, ['Column 6']);
    await press(canvasElement, 'companion-line-save');
    await expect(
      await pageOf(canvasElement).findByText(/Couldn’t update saved lines/)
    ).toBeVisible();
  },
};

export const PracticeChoices: Story = {
  args: { ply: 2, entries: [LONG_LINE] },
  play: async ({ canvasElement }) => {
    const page = pageOf(canvasElement);
    await press(canvasElement, OPEN);
    await playMoves(canvasElement, ['Column 6', 'Column 5']);
    await press(canvasElement, 'companion-analysis-undo');
    await expect(page.queryByTestId('companion-rehearse-start')).toBeNull();
    await press(canvasElement, 'companion-practice-open');
    await expect(
      await page.findByRole('dialog', { name: 'Practice' })
    ).toBeVisible();
    for (const choice of [
      'companion-rehearse-start',
      'companion-rehearse-start-black',
      'companion-practice-due',
      'companion-opponent-start',
    ]) {
      const action = page.getByTestId(choice);
      await expect(action).toBeVisible();
      await expect(
        action.getBoundingClientRect().height
      ).toBeGreaterThanOrEqual(44);
    }
    await press(canvasElement, 'companion-practice-close');
    await expect(page.getByTestId('companion-analysis-path')).toHaveTextContent(
      'Column 6'
    );
    await press(canvasElement, 'companion-practice-open');
  },
};

/** Rehearsing a line from memory: the last move was wrong and the right one is shown. */
export const RehearseWithHelp: Story = {
  args: { ply: 2, entries: [LONG_LINE] },
  play: async ({ canvasElement }) => {
    const page = pageOf(canvasElement);
    await press(canvasElement, OPEN);
    await playMoves(canvasElement, ['Column 5', 'Column 2', 'Column 6']);
    await press(
      canvasElement,
      'companion-practice-open',
      'companion-rehearse-start'
    );
    await playMoves(canvasElement, ['Column 1']);
    await expect(await page.findByText(/differs from your line/)).toBeVisible();
    await press(canvasElement, 'companion-rehearse-reveal');
    await expect(
      await page.findByTestId('companion-rehearse-play')
    ).toBeVisible();
  },
};

/** A due line recalled without help: its solution, and the next exercise that is due. */
export const RehearseComplete: Story = {
  args: {
    ply: 2,
    entries: [
      savedLine(['5', '4'], { practice: { white: DUE } }),
      savedLine(['4', '5'], {
        practice: { white: { ...DUE, due: DUE.due + 1000 } },
      }),
    ],
  },
  play: async ({ canvasElement }) => {
    const page = pageOf(canvasElement);
    await press(canvasElement, OPEN, 'companion-practice-due');
    await playMoves(canvasElement, ['Column 6']);
    await expect(
      await page.findByText('You recalled the whole line.')
    ).toBeVisible();
    await press(canvasElement, 'companion-rehearse-solution');
    await expect(
      await page.findByTestId('companion-rehearse-complete')
    ).toHaveTextContent('Column 6 · Column 5');
    await expect(
      await page.findByTestId('companion-practice-due')
    ).toBeVisible();
  },
};

/** A tried line as a code to send, just copied. */
export const ShareLine: Story = {
  args: { ply: 2 },
  play: async ({ canvasElement }) => {
    await press(canvasElement, OPEN);
    await playMoves(canvasElement, ['Column 6']);
    await press(canvasElement, 'companion-line-share', 'companion-line-copy');
    await expect(
      await pageOf(canvasElement).findByText('Line copied')
    ).toBeVisible();
  },
};

/** One move past the longest line that fits in a code: the line cannot be sent, and it says how long one may be. */
export const ShareLineTooLong: Story = {
  args: { ply: 2, entries: [LONGEST_LINE] },
  render: (args) => <WideBoardAnalysisStory args={args} game={LONG_GAME} />,
  play: async ({ canvasElement }) => {
    await press(
      canvasElement,
      OPEN,
      'companion-line-saved',
      'companion-line-restore'
    );
    await playMoves(canvasElement, ['A1']);
    const page = pageOf(canvasElement);
    const last = await page.findByTestId('companion-analysis-step-129');
    await expect(last).toHaveAttribute('aria-current', 'step');
    await expect(last).toHaveAccessibleName(/Line move 129 · A1, /);
    await expect(last.getBoundingClientRect().height).toBeGreaterThanOrEqual(
      44
    );
    await expect(last.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
    await expect(page.getByTestId('companion-analysis-path')).toHaveTextContent(
      'Move 129 · A1'
    );
    await press(canvasElement, 'companion-line-share');
    await expect(
      await pageOf(canvasElement).findByText(/Can’t share this line/)
    ).toBeVisible();
  },
};

/** A pasted code belongs to another game, so the line on the board stays. */
export const OpenSharedInvalid: Story = {
  args: { ply: 2 },
  play: async ({ canvasElement }) => {
    const page = pageOf(canvasElement);
    await press(canvasElement, OPEN);
    await playMoves(canvasElement, ['Column 6']);
    await press(canvasElement, 'companion-line-share');
    await userEvent.type(
      await page.findByTestId('companion-line-input'),
      'not a line'
    );
    await press(canvasElement, 'companion-line-open');
    await expect(
      await page.findByTestId('companion-line-invalid')
    ).toBeVisible();
    await press(canvasElement, 'companion-line-share-close');
    await expect(
      await page.findByTestId('companion-analysis-path')
    ).toHaveTextContent('Column 6');
    await press(canvasElement, 'companion-line-share');
    await expect(await page.findByTestId('companion-line-input')).toHaveValue(
      'not a line'
    );
    await expect(page.getByTestId('companion-line-invalid')).toBeVisible();
  },
};
