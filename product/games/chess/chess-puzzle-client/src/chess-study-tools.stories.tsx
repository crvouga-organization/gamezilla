import { StudyExplorer } from '@product/chess-study-client/opening-explorer';
import {
  type Lookup,
  openingLookup,
} from '@product/chess-study-client/opening-lookup';
import { START, trace } from '@product/chess-study-client/study-lines';
import { withScreenFrame } from '@product/game-puzzle-client/puzzle-screen-story.example';
import { createSignal } from 'solid-js';
import { expect, userEvent } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { withChessPuzzleBoardContext } from './chess-puzzle-story.example';
import { ChessStudy } from './chess-study';
import {
  fullStudyKv,
  STORY_REPERTOIRE,
  StoryStudy,
  studyKv,
  studyPage,
  unreadableStudyKv,
} from './chess-study.example';

const EN_PASSANT =
  'rnbqkbnr/1pp1pppp/p7/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3';

const TWO_GAMES = `[Event "Club night"]
[White "Ana"]
[Black "Ben"]

1. e4 e5 2. Nf3 Nc6 3. Bb5 *

[Event "Return game"]
[White "Ben"]
[Black "Ana"]

1. d4 Nf6 2. c4 e6 *`;

const CHESS960_GAME = `[Variant "Chess960"]
[SetUp "1"]
[FEN "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"]

1. e4 e5 *`;

const meta = {
  id: 'screens-games-chess-study-tools',
  title: 'Screens/Space/Boards/Chess/Study tools',
  component: ChessStudy,
  decorators: [withScreenFrame, withChessPuzzleBoardContext],
  render: () => <StoryStudy kv={studyKv(STORY_REPERTOIRE)} fen={START} />,
  parameters: { appRouter: true, controls: { disable: true } },
} satisfies Meta;
export default meta;
type Story = StoryObj;

/** Setting up a position: the pieces, whose turn it is, castling and en passant. */
export const EditPosition: Story = {
  render: () => <StoryStudy kv={studyKv()} fen={EN_PASSANT} />,
  play: async ({ canvasElement }) => {
    const { page, press } = studyPage(canvasElement);
    await press('Edit position');
    await expect(
      await page.findByText('En passant target')
    ).toBeInTheDocument();
    await expect(page.getByText('Castling rights')).toBeInTheDocument();
    await expect(
      page.getByRole('button', { name: 'Analyze position' })
    ).toBeEnabled();
  },
};

/** A cleared board cannot be analyzed until both kings are back. */
export const EditPositionWithoutKings: Story = {
  play: async ({ canvasElement }) => {
    const { page, press } = studyPage(canvasElement);
    await press('Edit position');
    await press('Clear board');
    await expect(
      await page.findByText('Place one king of each color.')
    ).toBeInTheDocument();
    await expect(
      page.getByRole('button', { name: 'Analyze position' })
    ).toBeDisabled();
  },
};

/** The position as text, copied to share it. */
export const ShareFen: Story = {
  play: async ({ canvasElement }) => {
    const { page, press, openTools } = studyPage(canvasElement);
    await openTools('Import/export');
    await press('Share or import FEN');
    await press('Copy FEN');
    await expect(await page.findByText('FEN copied.')).toBeInTheDocument();
  },
};

/** Text that is no position: what to check, and the way back to the current one. */
export const InvalidFen: Story = {
  play: async ({ canvasElement }) => {
    const { page, press, paste, openTools } = studyPage(canvasElement);
    await openTools('Import/export');
    await press('Share or import FEN');
    await paste('Position FEN', 'rnbqkbnr/pppppppp w KQkq');
    await press('Analyze FEN');
    await expect(await page.findByText(/^Invalid FEN\./)).toBeInTheDocument();
    await expect(
      page.getByRole('button', { name: 'Restore current FEN' })
    ).toBeInTheDocument();
  },
};

/** The whole study written as PGN, ready to copy, with the ways to export it. */
export const ExportStudy: Story = {
  play: async ({ canvasElement }) => {
    const { page, press, openTools } = studyPage(canvasElement);
    await openTools('Analysis');
    await press('1. e4');
    await userEvent.click(
      await page.findByRole('tab', { name: 'Import/export' })
    );
    await press('Import or export PGN');
    await press('Export entire study with line names');
    await expect(
      await page.findByRole('button', { name: 'Copy PGN' })
    ).toBeInTheDocument();
    await expect(
      page.getByRole('button', { name: 'Export current line to PGN field' })
    ).toBeDisabled();
  },
};

/** Pasted games to choose from before they join the study. */
export const ChooseGames: Story = {
  render: () => <StoryStudy kv={studyKv()} fen={START} />,
  play: async ({ canvasElement }) => {
    const { page, press, paste, openTools } = studyPage(canvasElement);
    await openTools('Import/export');
    await press('Import or export PGN');
    await paste('Study PGN', TWO_GAMES);
    await press('Preview games');
    await expect(
      await page.findByText('Selected games · 2 of 2')
    ).toBeInTheDocument();
    await expect(
      page.getByRole('button', { name: /^Game 1 · Club night/ })
    ).toBeInTheDocument();
  },
};

/** A pasted Chess960 game opens as its own board, not as a saved line. */
export const ImportChess960: Story = {
  render: () => <StoryStudy kv={studyKv()} fen={START} />,
  play: async ({ canvasElement }) => {
    const { page, press, paste, openTools } = studyPage(canvasElement);
    await openTools('Import/export');
    await press('Import or export PGN');
    await paste('Study PGN', CHESS960_GAME);
    await expect(
      await page.findByRole('button', { name: 'Import and analyze' })
    ).toBeEnabled();
    await expect(
      page.queryByRole('button', { name: 'Preview games' })
    ).toBeNull();
  },
};

/** The saved lines could not be read: nothing is replaced until a retry works. */
export const LoadFailed: Story = {
  render: () => <StoryStudy kv={unreadableStudyKv()} fen={START} />,
  play: async ({ canvasElement }) => {
    const { page } = studyPage(canvasElement);
    await expect(
      await page.findByRole('button', { name: 'Retry loading' })
    ).toBeVisible();
  },
};

/** A note the device could not keep: retry it, or leave without it. */
export const SaveFailed: Story = {
  render: () => <StoryStudy kv={fullStudyKv(STORY_REPERTOIRE)} fen={START} />,
  play: async ({ canvasElement }) => {
    const { page, press, paste, openTools } = studyPage(canvasElement);
    await openTools('Analysis');
    await press('1. e4');
    await paste('Comment on 1. e4', 'Best by test');
    await expect(
      await page.findByRole('button', { name: 'Retry save' })
    ).toBeInTheDocument();
    await userEvent.click(await page.findByTestId('study-tools-close'));
    await press('Done');
    await expect(
      await page.findByRole('button', { name: 'Leave without saving' })
    ).toBeVisible();
  },
};

export const ChallengeSaveFailed: Story = {
  render: () => <StoryStudy kv={fullStudyKv([])} fen={START} />,
  play: async ({ canvasElement }) => {
    const { page, press, move, openTools } = studyPage(canvasElement);
    await openTools('Train');
    await press('Survival');
    await move('d5', 'c7');
    await expect(await page.findByText('Missed')).toBeVisible();
    await press('Done');
    await expect(
      await page.findByRole('dialog', { name: 'Study changes not saved' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Retry save' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Leave without saving' })
    ).toBeVisible();
  },
};

function explorer(lookup: Lookup) {
  const [path, set] = createSignal<string[]>([]);
  const line = () => trace(START, path());
  return (
    <StudyExplorer
      position={line().at(-1)?.fen ?? START}
      lookup={lookup}
      play={(uci) => set([...path(), uci])}
      back={() => set(path().slice(0, -1))}
      line={line()
        .map((move) => move.san)
        .join(' ')}
    />
  );
}

/** Popularity and score can favor different moves. */
export const PublicOpenings: Story = {
  render: () =>
    explorer(
      openingLookup(async () =>
        Response.json({
          [START.split(' ', 4).join(' ')]: [
            ['e2e4', 120, 20, 110],
            ['d2d4', 60, 10, 30],
            ['c2c4', 1, 0, 0],
          ],
        })
      )
    ),
  play: async ({ canvasElement }) => {
    const { page, press, choose } = studyPage(canvasElement);
    await press('Opening explorer');
    await expect(await page.findByText(/e4 was played most/)).toBeVisible();
    await expect(
      page.getByRole('button', { name: /Play c4 · English Opening/ })
    ).toBeVisible();
    await choose('Highest score');
    await expect(page.queryByRole('button', { name: /Play c4/ })).toBeNull();
    await expect(
      page.getAllByRole('button', { name: /^Play / })[0]
    ).toHaveAccessibleName(/Play d4 · Queen's Pawn Game/);
    await press(/Play e4/);
    await expect(await page.findByText(/No sample here/)).toBeVisible();
    await press('Undo move');
    await expect(await page.findByText(/65% with d4/)).toBeVisible();
  },
};

/** A player can follow named moves on the device while the public results are unavailable. */
export const OpeningUnavailable: Story = {
  render: () => explorer(async () => null),
  play: async ({ canvasElement }) => {
    const { page, press, paste } = studyPage(canvasElement);
    await press('Opening explorer');
    await expect(
      await page.findByRole('button', { name: 'Retry opening explorer' })
    ).toBeEnabled();
    await paste('Find a named move', 'e4');
    await press(/Play e4 · King's Pawn Game/);
    await expect(
      await page.findByRole('button', { name: /Play c5 · Sicilian Defense/ })
    ).toBeEnabled();
    await expect(page.queryByText(/rated games/)).toBeNull();
  },
};
