import { present } from '@platform/assert-shared/present';
import { START } from '@product/chess-study-client/study-lines';
import { withScreenFrame } from '@product/game-puzzle-client/puzzle-screen-story.example';
import { expect } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { withChessPuzzleBoardContext } from './chess-puzzle-story.example';
import { ChessStudy } from './chess-study';
import {
  challengedStudyKv,
  STORY_REPERTOIRE,
  STORY_REPLIES,
  StoryStudy,
  studyKv,
  studyPage,
} from './chess-study.example';

const ITALIAN =
  'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3';
const DRAWN = '8/8/4k3/8/8/4K3/8/8 w - - 0 1';

const meta = {
  id: 'screens-games-chess-study',
  title: 'Screens/Space/Boards/Chess/Study',
  component: ChessStudy,
  decorators: [withScreenFrame, withChessPuzzleBoardContext],
  render: () => <StoryStudy kv={studyKv(STORY_REPERTOIRE)} fen={START} />,
  parameters: { appRouter: true, controls: { disable: true } },
} satisfies Meta;
export default meta;
type Story = StoryObj;

/** A saved opening: its moves to jump to, the replies it branches into, and the annotations at the selected move. */
export const SavedOpening: Story = {
  play: async ({ canvasElement }) => {
    const { page, press, openTools } = studyPage(canvasElement);
    await openTools('Analysis');
    await press('1. e4');
    await expect(
      await page.findByText('Jump to a move in Italian Game')
    ).toBeInTheDocument();
    await expect(page.getByText('Saved continuations')).toBeInTheDocument();
    await expect(
      page.getByRole('textbox', { name: 'Comment on 1. e4' })
    ).toBeInTheDocument();
  },
};

/** A move with its comment, its symbol and the arrow and square marked on the board. */
export const MoveNotes: Story = {
  play: async ({ canvasElement }) => {
    const { page, press, choose, openTools } = studyPage(canvasElement);
    await openTools('Analysis');
    await press(/^3\. Bc4/);
    await press('Board markings');
    await choose('Arrow');
    await expect(
      await page.findByRole('textbox', { name: /^Comment on 3\. Bc4/ })
    ).toHaveValue('Aims at f7 and clears the way to castle.');
    await expect(
      page.getByRole('button', { name: 'Clear symbols' })
    ).toBeInTheDocument();
    await expect(
      page.getByText('Choose both ends of the arrow.')
    ).toBeInTheDocument();
    await expect(
      page.getByText('Green arrow from c4 to f7')
    ).toBeInTheDocument();
  },
};

/** The lines kept on this device, each with how practice went and when it is due. */
export const SavedLines: Story = {
  play: async ({ canvasElement }) => {
    const { page, openLines } = studyPage(canvasElement);
    await openLines();
    await expect(
      await page.findByRole('searchbox', { name: 'Search saved lines' })
    ).toBeVisible();
    await expect(
      page.queryByRole('button', { name: 'Show engine' })
    ).toBeNull();
    await expect(
      page.queryByRole('button', { name: 'Import or export PGN' })
    ).toBeNull();
    await expect(
      await page.findByRole('button', { name: 'Resume Italian Game' })
    ).toBeInTheDocument();
    await expect(page.getByText('Mastered as White')).toBeInTheDocument();
    await expect(
      page.getByRole('button', { name: 'Show more' })
    ).toBeInTheDocument();
  },
};

export const LongLineName: Story = {
  play: async ({ canvasElement }) => {
    const { page, press, openLines, paste } = studyPage(canvasElement);
    const name = 'Italian Game, preparing to castle and attack f7';
    await openLines();
    await press('Rename Italian Game');
    await paste('Line name', name);
    await press('Save name');
    await press(`Resume ${name}`);
    const title = await page.findByRole('heading', { name });
    const heading = present(
      title.closest('[data-game-heading]'),
      'Study heading'
    ).getBoundingClientRect();
    for (const item of [
      title,
      page.getByRole('button', { name: 'Done' }),
      page.getByRole('button', { name: 'Study tools' }),
    ]) {
      await expect(item).toBeVisible();
      const bounds = item.getBoundingClientRect();
      await expect(bounds.top).toBeGreaterThanOrEqual(heading.top - 1);
      await expect(bounds.bottom).toBeLessThanOrEqual(heading.bottom + 1);
      await expect(bounds.left).toBeGreaterThanOrEqual(heading.left - 1);
      await expect(bounds.right).toBeLessThanOrEqual(heading.right + 1);
    }
  },
};

export const EmptyLibrary: Story = {
  render: () => <StoryStudy kv={studyKv()} fen={START} />,
  play: async ({ canvasElement }) => {
    const { page, openLines } = studyPage(canvasElement);
    await openLines();
    await expect(await page.findByText('No saved lines yet')).toBeVisible();
    await expect(
      page.getByText(/Make a move on the analysis board/)
    ).toBeVisible();
  },
};

/** The lines due for review as White, with one practice run over all of them. */
export const DueLines: Story = {
  play: async ({ canvasElement }) => {
    const { page, choose, openLines } = studyPage(canvasElement);
    await openLines();
    await choose('Due for review');
    await expect(
      await page.findByText('1 of 6 saved lines')
    ).toBeInTheDocument();
    await expect(
      page.getByText('Practice matching variations (1)')
    ).toBeInTheDocument();
    await expect(
      page.getByRole('button', { name: 'Resume Ruy Lopez' })
    ).toBeInTheDocument();
  },
};

/** A search that matches no saved line says so and offers to reset it. */
export const NoMatchingLines: Story = {
  play: async ({ canvasElement }) => {
    const { page, paste, openLines } = studyPage(canvasElement);
    await openLines();
    await paste('Search saved lines', 'Benoni');
    await expect(
      await page.findByText('No saved lines match these filters.')
    ).toBeInTheDocument();
    await expect(
      page.getByRole('button', { name: 'Reset filters' })
    ).toBeInTheDocument();
  },
};

/** Naming a saved line, in the row it belongs to. */
export const RenameLine: Story = {
  play: async ({ canvasElement }) => {
    const { page, press, openLines } = studyPage(canvasElement);
    await openLines();
    await press('Rename Italian Game');
    await expect(
      await page.findByRole('textbox', { name: 'Line name' })
    ).toHaveValue('Italian Game');
    await expect(page.getByRole('button', { name: 'Save name' })).toBeEnabled();
  },
};

/** Removing a saved line asks first and says what stays. */
export const ConfirmRemoval: Story = {
  play: async ({ canvasElement }) => {
    const { page, press, openLines } = studyPage(canvasElement);
    await openLines();
    await press('Remove line Italian Game');
    await expect(
      await page.findByRole('button', { name: 'Confirm removal' })
    ).toBeInTheDocument();
  },
};

/** A removed line can be brought back until the study changes. */
export const RemovalUndo: Story = {
  play: async (context) => {
    await ConfirmRemoval.play?.(context);
    const { page, press } = studyPage(context.canvasElement);
    await press('Confirm removal');
    await expect(
      await page.findByText('Removed line Italian Game.')
    ).toBeInTheDocument();
    await expect(
      page.getByRole('button', { name: 'Undo removal' })
    ).toBeInTheDocument();
  },
};

/** Practicing saved replies as Black: one variation mastered, another to go. */
export const VariationMastered: Story = {
  render: () => <StoryStudy kv={studyKv(STORY_REPLIES)} fen={START} />,
  play: async ({ canvasElement }) => {
    const { page, press, move, openTools } = studyPage(canvasElement);
    await openTools('Train');
    await press('Play as Black');
    await move('e7', 'e5');
    await expect(
      await page.findByRole('button', { name: 'Next variation' })
    ).toBeVisible();
    await expect(page.getByText('1 of 2 variations mastered')).toBeVisible();
  },
};

/** A variation finished with a hint does not count: retry it unaided. */
export const VariationWithHint: Story = {
  render: () => <StoryStudy kv={studyKv(STORY_REPLIES)} fen={START} />,
  play: async ({ canvasElement }) => {
    const { page, press, move, openTools } = studyPage(canvasElement);
    await openTools('Train');
    await press('Play as Black');
    await press('Hint');
    await move('e7', 'e5');
    await expect(
      await page.findByRole('button', { name: 'Retry line' })
    ).toBeVisible();
    await expect(page.getByText('Retry to count this line.')).toBeVisible();
  },
};

/** A saved line from a drawn position has nothing to practice. */
export const NothingToPractice: Story = {
  render: () => (
    <StoryStudy
      kv={studyKv([{ position: DRAWN, actions: ['e3e4'], result: 'branch' }])}
      fen={DRAWN}
    />
  ),
  play: async ({ canvasElement }) => {
    const { page, press, openTools } = studyPage(canvasElement);
    await openTools('Train');
    await press('Play as White');
    await expect(
      await page.findByText('No playable variations for this side.')
    ).toBeInTheDocument();
  },
};

/** A built-in tactic solved unaided: the next one is the way on. */
export const TacticSolved: Story = {
  render: () => <StoryStudy kv={studyKv()} />,
  play: async ({ canvasElement }) => {
    const { page, press, move, openTools } = studyPage(canvasElement);
    await openTools('Train');
    await press('Back rank');
    await move('e1', 'e8');
    await expect(
      await page.findByRole('button', { name: 'Next tactic' })
    ).toBeVisible();
    await openTools('Train');
    await expect(
      await page.findByRole('button', { name: '✓ Back rank' })
    ).toBeInTheDocument();
  },
};

/** The practice challenges once today's tactic is solved, with the best scores. */
export const DailyTacticSolved: Story = {
  render: () => <StoryStudy kv={challengedStudyKv()} />,
  play: async ({ canvasElement }) => {
    const { page, openTools } = studyPage(canvasElement);
    await openTools('Train');
    await expect(
      await page.findByText('Daily tactic solved')
    ).toBeInTheDocument();
    await expect(
      page.getByText('Best scores · Rush 12 · Survival 9 · Streak 4')
    ).toBeInTheDocument();
  },
};

/** The rules of a survival run, beside its board. */
export const PuzzleSurvivalRules: Story = {
  render: () => <StoryStudy kv={studyKv()} />,
  play: async ({ canvasElement }) => {
    const { page, press, openTools, openLines } = studyPage(canvasElement);
    await openTools('Train');
    await press('Survival');
    await openLines();
    await expect(
      await page.findByText(/^Each correct line scores one point/)
    ).toBeInTheDocument();
  },
};

export const BareKingsRace: Story = {
  render: () => <StoryStudy kv={studyKv()} fen={DRAWN} />,
  play: async ({ canvasElement }) => {
    const { page, press, openTools, move } = studyPage(canvasElement);
    await openTools('Analysis');
    await expect(
      page.queryByRole('button', { name: 'Three-Check' })
    ).toBeNull();
    await press('King of the Hill');
    await move('e3', 'e4');
    await expect(await page.findByText('White wins')).toBeVisible();
  },
};

/** Inspect why the king cannot leave the queen's diagonal. */
export const EngineAtCheckmate: Story = {
  render: () => (
    <StoryStudy
      kv={studyKv()}
      fen="rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3"
    />
  ),
  play: async ({ canvasElement }) => {
    const { page, press, openTools } = studyPage(canvasElement);
    await openTools('Analysis');
    await press('Show engine');
    await expect(
      await page.findByText('Engine lines · White’s perspective')
    ).toBeInTheDocument();
    await expect(page.getAllByText(/Checkmate/).length).toBeGreaterThan(1);
    await expect(page.queryByText(/Select a line to play/)).toBeNull();
    await expect(
      page.queryByText('Play both sides from this position')
    ).toBeNull();
    await press('Inspect king squares');
    await expect(
      page.getByText(/f2 · Covered by the queen on h4/)
    ).toBeVisible();
    await expect(
      page.getByText(/d1 · Occupied by White’s queen/)
    ).toBeVisible();
  },
};

export const ComputerPicker: Story = {
  render: () => <StoryStudy kv={studyKv()} fen={START} />,
  play: async ({ canvasElement }) => {
    const { page, press, choose } = studyPage(canvasElement);
    await press('Play from here');
    await choose('Kit');
    await expect(page.getByText(/Kit looks for checks/)).toBeVisible();
    await expect(page.getByRole('radio', { name: /^Steady/ })).toHaveAttribute(
      'aria-checked',
      'true'
    );
  },
};

/** A practice game against the computer, with the moves played so far. */
export const ComputerGameMoves: Story = {
  render: () => <StoryStudy kv={studyKv()} fen={START} />,
  play: async ({ canvasElement }) => {
    const { page, press, move, openLines, wait } = studyPage(canvasElement);
    await press('Play from here');
    await press('Play as White');
    await move('e2', 'e4');
    wait(500);
    const analyze = await page.findByRole('button', {
      name: 'Analyze game',
      hidden: true,
    });
    if (analyze.getAttribute('data-bar-overflow') === 'true') {
      await press('More');
    }
    await expect(analyze).toBeVisible();
    await openLines();
    await expect(
      await page.findByText(/^This practice game is temporary/)
    ).toBeInTheDocument();
    await expect(page.getByText(/^1\. e4 1\.\.\. /)).toBeInTheDocument();
  },
};

/** The computer could not find its reply: ask it again, or take the move back. */
export const ComputerReplyFailed: Story = {
  render: () => (
    <StoryStudy
      kv={studyKv()}
      fen={ITALIAN}
      random={() => {
        throw new Error('No reply');
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    const { page, press, wait } = studyPage(canvasElement);
    await press('Play from here');
    await press('Play as White');
    await page.findByText(/Opponent replying/);
    wait(500);
    await expect(
      await page.findByRole('button', { name: 'Retry reply' })
    ).toBeVisible();
  },
};
