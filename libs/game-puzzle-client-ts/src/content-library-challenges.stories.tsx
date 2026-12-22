import type { AttemptLibrary } from '@libs/game-puzzle-shared-ts/attempt-library';
import { TurnGamesProvider } from '@pkgs/turn-game-client-ts/turn-games-context';
import {
  createTurnGames,
  type GameRules,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { Show } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { ContentLibraryScreen } from './content-library-screen';
import { playedPuzzles } from './content-story-attempts.example';
import { COUNTING } from './content-story-counting.example';
import { shippedEdition } from './content-story-editions.example';
import { NOTHING_PLAYED, StoryPuzzleGame } from './content-story-game.example';
import { StorySpace, spaceTables } from './content-story-space.example';

type ChallengeStoryProps = {
  readonly play: AttemptLibrary;
  readonly rules?: (() => Promise<void>) | undefined;
  readonly onOpen: (subject: unknown) => void;
};

function rulesLoading(prepare: () => Promise<void>) {
  const rules: GameRules = {
    id: COUNTING,
    recognizes: (position) => position === '0',
    initial: () => '0',
    play: () => null,
    replay: () => '0',
    legal: () => [],
    canWin: () => false,
    moves: () => [],
    prepare,
  };
  return createTurnGames([{ rules, capabilities: {} }]);
}

function ChallengeStory(props: ChallengeStoryProps) {
  return (
    <StoryPuzzleGame
      play={props.play}
      open={props.onOpen}
      tables={spaceTables('host')}
    >
      {() => (
        <Show when={props.rules} keyed fallback={<ContentLibraryScreen />}>
          {(prepare) => (
            <TurnGamesProvider rules={rulesLoading(prepare)} presentations={[]}>
              <StorySpace>
                <ContentLibraryScreen />
              </StorySpace>
            </TurnGamesProvider>
          )}
        </Show>
      )}
    </StoryPuzzleGame>
  );
}

const FIVE = shippedEdition('Count to 5');
const SEVEN = shippedEdition('Count to 7');
const PACK = shippedEdition('First counts').id;

const meta = {
  id: 'screens-puzzle-packs-home-challenges',
  title: 'Screens/Space/Puzzle packs/Home challenges',
  component: ContentLibraryScreen,
  render: (args) => (
    <ChallengeStory play={args.play} rules={args.rules} onOpen={args.onOpen} />
  ),
  parameters: {
    appRouter: true,
    appViewport: true,
    controls: { disable: true },
  },
  args: { play: NOTHING_PLAYED, onOpen: fn() },
} satisfies Meta<ChallengeStoryProps>;
export default meta;
type Story = StoryObj<Omit<typeof meta, 'component'>>;

/** Today's puzzle waits above the packs, with the time until the next one. */
export const DailyNotStarted: Story = {
  play: async ({ args, canvasElement }) => {
    await userEvent.click(
      await within(canvasElement).findByTestId('content-daily-play')
    );
    await expect(args.onOpen).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'attempt' })
    );
  },
};

/** Today's puzzle is solved, and an older one with a star to win is suggested. */
export const DailySolvedWithPractice: Story = {
  args: {
    play: playedPuzzles([
      { source: FIVE, pack: PACK, counts: [0, 2, 4, 5], stars: 3 },
      {
        source: SEVEN,
        pack: PACK,
        counts: [0, 1, 2, 3, 4, 5, 6, 7],
        stars: 1,
        daysAgo: 4,
      },
    ]),
  },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByTestId('content-practice-play')
    ).toBeEnabled();
  },
};

/** In a space, the game's rules are still loading: no challenge yet. */
export const RulesLoading: Story = {
  args: { rules: () => new Promise(() => undefined) },
};

/** The game's rules did not load: the daily puzzle says so and retries. */
export const DailyUnavailable: Story = {
  args: { rules: () => Promise.reject(new Error('offline')) },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText(/^Daily challenge unavailable/)
    ).toBeVisible();
  },
};
