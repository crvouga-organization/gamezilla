import { utcDayOf } from '@platform/turn-game-shared/daily-puzzles';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import type { DailyResultRow } from '@product/game-puzzle-daily-shared/daily-results';
import type { AttemptLibrary } from '@product/game-puzzle-shared/attempt-library';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { Show } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { playedPuzzles } from './content-story-attempts.example';
import { COUNTING } from './content-story-counting.example';
import { shippedEdition } from './content-story-editions.example';
import { STORY_ME, STORY_NOW } from './content-story-engine.example';
import { NOTHING_PLAYED, StoryPuzzleGame } from './content-story-game.example';
import { StorySpace, spaceTables } from './content-story-space.example';
import { PuzzlePacksLibraryScreen } from './puzzle-packs-library-screen';

type ChallengeStoryProps = {
  readonly play: AttemptLibrary;
  readonly results?: readonly DailyResultRow[] | undefined;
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
      tables={{
        ...spaceTables('host'),
        puzzle_content_daily_results: () => props.results ?? [],
      }}
    >
      {() => (
        <Show when={props.rules} keyed fallback={<PuzzlePacksLibraryScreen />}>
          {(prepare) => (
            <TurnGamesProvider rules={rulesLoading(prepare)} presentations={[]}>
              <StorySpace>
                <PuzzlePacksLibraryScreen />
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
  title: 'Screens/Space/Puzzle Practice/Puzzle Packs/Home challenges',
  component: PuzzlePacksLibraryScreen,
  render: (args) => (
    <ChallengeStory
      play={args.play}
      results={args.results}
      rules={args.rules}
      onOpen={args.onOpen}
    />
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

const minutesAgo = (minutes: number) =>
  new Date(STORY_NOW - minutes * 60_000).toISOString();

const SOLVED_TODAY: DailyResultRow = {
  id: 'story-result',
  owner_id: STORY_ME,
  game_id: COUNTING,
  day: utcDayOf(STORY_NOW),
  puzzle_id: 'first-counts-5',
  outcome: 'solved',
  moves: 3,
  duration_ms: 41_000,
  hints: 0,
  stars: 3,
  started_at: minutesAgo(9),
  finished_at: minutesAgo(8),
  solved_at: minutesAgo(8),
};

/** Today's puzzle is solved, and an older one with a star to win is suggested. */
export const DailySolvedWithPractice: Story = {
  args: {
    results: [SOLVED_TODAY],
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
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('content-practice-play')
    ).toBeEnabled();
    await expect(
      await canvas.findByTestId('content-daily-share')
    ).toBeEnabled();
  },
};

/** In a space, the game's rules are still loading: the daily card keeps its place and the packs stay. */
export const RulesLoading: Story = {
  args: { rules: () => new Promise(() => undefined) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('content-daily-challenge')
    ).toBeVisible();
    await expect(canvas.getByTestId('content-daily-play')).toBeDisabled();
    await expect(
      await canvas.findByTestId('content-library-browse')
    ).toBeVisible();
  },
};

/** The game's rules did not load: the daily puzzle says so and retries. */
export const DailyUnavailable: Story = {
  args: { rules: () => Promise.reject(new Error('offline')) },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText(/^Daily puzzle unavailable/)
    ).toBeVisible();
  },
};
