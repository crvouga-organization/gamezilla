import {
  DEFAULT_LEXICON_KEY,
  loadLexicon,
  requireLexicon,
} from '@libs/word-tiles-shared-ts/word-tiles-lexicon';
import {
  decodePuzzle,
  encodePuzzle,
} from '@libs/word-tiles-shared-ts/word-tiles-puzzle';
import { wordTilesSeedPacks } from '@libs/word-tiles-shared-ts/word-tiles-seed-packs';
import { Region } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { expect, fn, userEvent, within } from 'storybook/test';
import {
  createJSXDecorator,
  type Meta,
  type StoryObj,
} from 'storybook-solidjs-vite';
import { STORY_LEXICON } from './word-tiles-board-view.example';
import { DailyPractice } from './word-tiles-daily';
import { WordTilesPuzzlePlayerView } from './word-tiles-puzzle-player-view';

const RELAY = wordTilesSeedPacks[0]?.puzzles[0];

const meta = {
  id: 'screens-games-word-tiles-relay',
  title: 'Screens/Space/Boards/Word Tiles/Daily and relay',
  component: WordTilesPuzzlePlayerView,
  decorators: [
    createJSXDecorator((Story) => (
      <Region purpose="boardEditor">
        <Story />
      </Region>
    )),
  ],
  loaders: [
    async () => {
      await loadLexicon(DEFAULT_LEXICON_KEY);
      return {};
    },
  ],
  parameters: {
    appRouter: true,
    controls: { exclude: ['onAction', 'lexicon'] },
  },
  args: {
    definition: RELAY?.definition ?? '',
    state: JSON.stringify({ v: 2, plays: [] }),
    disabled: false,
    lexicon: STORY_LEXICON,
    onAction: fn(),
    onReturnToLibrary: fn(),
    onRetryLexicon: fn(),
  },
} satisfies Meta<typeof WordTilesPuzzlePlayerView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Today's daily puzzle, opened over the pack's own: its name and difficulty, Retry and the way back. */
export const DailyPuzzleOpen: Story = {
  render: (args) => (
    <DailyPractice disabled={false} library={args.onReturnToLibrary}>
      <WordTilesPuzzlePlayerView
        definition={args.definition}
        state={args.state}
        disabled={args.disabled}
        lexicon={args.lexicon}
        onAction={args.onAction}
        onReturnToLibrary={args.onReturnToLibrary}
        onRetryLexicon={args.onRetryLexicon}
      />
    </DailyPractice>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Daily word puzzle' })
    );
    await expect(
      await canvas.findByText(/^Daily word puzzle · /)
    ).toBeVisible();
    await expect(
      await canvas.findByRole('button', { name: 'Retry today’s puzzle' })
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Back to puzzle' })
    ).toBeVisible();
  },
};

function relay(state: (witness: readonly string[]) => string, target?: number) {
  return {
    render: (args) => {
      const read = decodePuzzle(args.definition);
      if (!RELAY || !read.valid) throw new Error('Missing opening relay');
      return (
        <WordTilesPuzzlePlayerView
          disabled={args.disabled}
          onReturnToLibrary={args.onReturnToLibrary}
          definition={encodePuzzle(
            target === undefined ? read.value : { ...read.value, target }
          )}
          state={state(RELAY.witness)}
          lexicon={{
            status: 'ready',
            lexicon: requireLexicon(DEFAULT_LEXICON_KEY),
          }}
          onRetryLexicon={args.onRetryLexicon}
          onAction={args.onAction}
        />
      );
    },
  } satisfies Story;
}

const allRacksPlayed = (witness: readonly string[]) =>
  JSON.stringify({ v: 2, plays: witness });

/** A relay solved on its last rack: what each rack scored, and the way back to the library. */
export const RelaySolved: Story = {
  ...relay(allRacksPlayed),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('relay-score')).toHaveTextContent(
      'Relay solved'
    );
    await expect(
      canvas.getByRole('button', { name: 'Puzzle library' })
    ).toBeVisible();
  },
};

/** Every rack played and still short of the target: Undo play takes the last one back. */
export const RelayFellShort: Story = {
  ...relay(allRacksPlayed, 30),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('relay-score')).toHaveTextContent(
      '8 short'
    );
    await expect(
      canvas.getByRole('button', { name: 'Undo play' })
    ).toBeEnabled();
  },
};

/** Saved relay progress this app cannot read: the board stays and the line says to restart. */
export const RelayUnreadable: Story = {
  ...relay(() => '{}'),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText(
        'This relay cannot be read. Restart the puzzle.'
      )
    ).toBeVisible();
  },
};
