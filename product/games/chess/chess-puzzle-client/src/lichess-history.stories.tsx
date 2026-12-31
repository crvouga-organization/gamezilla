import { ClipboardProvider } from '@platform/device-client/solid';
import { KvProvider } from '@platform/kv-client/solid';
import { IdProvider } from '@platform/uuid-client/solid';
import { openCopies } from '@product/chess-history-client/lichess-copies';
import { LichessHistoryView } from '@product/chess-history-client/lichess-history';
import { studyPgnReader } from '@product/chess-study-client/study-pgn-jobs';
import { withScreenFrame } from '@product/game-puzzle-client/puzzle-screen-story.example';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { withChessPuzzleBoardContext } from './chess-puzzle-story.example';
import { ChessStudy } from './chess-study';
import { studyKv } from './chess-study.example';

function record(
  number: number,
  opponent: string,
  result: string,
  moves: string
) {
  const id = `Game000${number}`;
  return JSON.stringify({
    id,
    createdAt: 1798600000000 - (number - 1) * 86400000,
    variant: 'standard',
    pgn: `[Event "Blitz"]
[Site "https://lichess.org/game/${id}"]
[White "River"]
[Black "${opponent}"]
[Variant "Standard"]
[Result "${result}"]

${moves} ${result}`,
  });
}

const games = [
  record(1, 'Pine', '1-0', '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O'),
  record(2, 'Kingfisher', '1/2-1/2', '1. d4 d5 2. c4 e6 3. Nc3 Nf6'),
  record(3, 'Juniper', '0-1', '1. f3 e5 2. g4 Qh4#'),
].join('\n');

const meta = {
  id: 'screens-games-chess-lichess',
  title: 'Screens/Space/History/Lichess',
  component: LichessHistoryView,
  decorators: [withScreenFrame, withChessPuzzleBoardContext],
  parameters: { appRouter: true },
  render: () => (
    <KvProvider value={studyKv()}>
      <ClipboardProvider value={{ writeText: () => Promise.resolve() }}>
        <IdProvider createId={() => 'story-import'} random={() => 0.5}>
          <LichessHistoryView
            Review={ChessStudy}
            reader={studyPgnReader}
            open={async () => {
              const storage = await openCopies('lichess-story');
              await storage.clear();
              return storage;
            }}
            request={async (user) =>
              user === 'River'
                ? new Response(games)
                : new Response(null, { status: 404 })
            }
          />
        </IdProvider>
      </ClipboardProvider>
    </KvProvider>
  ),
} satisfies Meta;
export default meta;
type Story = StoryObj;

export const Start: Story = {};
export const Imported: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await userEvent.type(await page.findByRole('textbox'), 'River');
    await userEvent.click(page.getByRole('button', { name: 'Import games' }));
    await expect(await page.findByText('Import complete.')).toBeVisible();
    await expect(page.getAllByText(/Imported from Lichess/)).toHaveLength(3);
  },
};

export const Replay: Story = {
  play: async (context) => {
    await Imported.play?.(context);
    const page = within(context.canvasElement);
    await userEvent.click(page.getByText('River vs Pine'));
    await expect(await page.findByTestId('chess-study-board')).toBeVisible();
    await userEvent.click(await page.findByText('First position'));
    await userEvent.click(await page.findByText('Next move'));
    await expect(await page.findByText('1. e4')).toBeVisible();
  },
};
