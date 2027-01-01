import { Region } from '@platform/ui-semantic-client/semantic-section';
import {
  DEFAULT_LEXICON_KEY,
  loadLexicon,
  requireLexicon,
} from '@product/word-tiles-shared/word-tiles-lexicon';
import {
  decodePuzzle,
  encodePuzzle,
} from '@product/word-tiles-shared/word-tiles-puzzle';
import { wordTilesSeedPacks } from '@product/word-tiles-shared/word-tiles-seed-packs';
import { expect, fn, userEvent, within } from 'storybook/test';
import {
  createJSXDecorator,
  type Meta,
  type StoryObj,
} from 'storybook-solidjs-vite';
import { STORY_LEXICON } from './word-tiles-board-view.example';
import { DailyPuzzlesLink } from './word-tiles-daily-puzzles-link';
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

/** The way to today's daily puzzle, over a puzzle from a pack. */
export const DailyPuzzleOpen: Story = {
  render: (args) => (
    <DailyPuzzlesLink disabled={false} library={args.onReturnToLibrary}>
      <WordTilesPuzzlePlayerView
        definition={args.definition}
        state={args.state}
        disabled={args.disabled}
        lexicon={args.lexicon}
        onAction={args.onAction}
        onReturnToLibrary={args.onReturnToLibrary}
        onRetryLexicon={args.onRetryLexicon}
      />
    </DailyPuzzlesLink>
  ),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Daily Puzzles' })
    );
    await expect(args.onReturnToLibrary).toHaveBeenCalled();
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
          context={args.context}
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

export const RelayUnreadable: Story = {
  ...relay(() => '{}'),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'This relay cannot be read.'
    );
    await expect(canvas.queryByTestId('word-tiles-puzzle-submit')).toBeNull();
    await expect(canvas.queryByTestId('word-tiles-puzzle-recall')).toBeNull();
    await userEvent.click(
      canvas.getByRole('button', { name: 'Puzzle library' })
    );
    await expect(args.onReturnToLibrary).toHaveBeenCalledOnce();
    await expect(args.onAction).not.toHaveBeenCalled();
  },
};

export const RelayUnreadablePack: Story = {
  ...relay(() => '{}'),
  args: { context: { kind: 'pack', shellOffersWayOn: true, onOpenPack: fn() } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'This attempt is kept.'
    );
    await expect(
      canvas.queryByRole('button', { name: 'Puzzle library' })
    ).toBeNull();
    await userEvent.click(
      canvas.getByRole('button', { name: 'Pack overview' })
    );
    await expect(args.context?.onOpenPack).toHaveBeenCalledOnce();
    await expect(args.onReturnToLibrary).not.toHaveBeenCalled();
    await expect(args.onAction).not.toHaveBeenCalled();
  },
};
