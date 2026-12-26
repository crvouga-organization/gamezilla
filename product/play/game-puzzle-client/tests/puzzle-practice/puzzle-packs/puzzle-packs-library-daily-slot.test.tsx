import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  FIRST_DAILY_DAY,
  UTC_DAY_MS,
} from '@platform/turn-game-shared/daily-puzzles';
import type { PuzzlePacks } from '@platform/turn-game-shared/game-puzzle-packs';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { Observation } from '@platform/ui-evidence-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  LibraryPlayerProvider,
  type PuzzlePackDailyActions,
} from '@product/game-puzzle-client/puzzle-pack-practice-choices';
import { ContentPlayPacksView } from '@product/game-puzzle-client/puzzle-packs-library-hub-view';
import type { ContentPlay } from '@product/game-puzzle-client/use-content-play';
import { dailyStanding } from '@product/game-puzzle-daily-shared/daily-results';
import { builtInEditions } from '@product/game-puzzle-shared/bundled-content';
import { indexPacks } from '@product/game-puzzle-shared/puzzle-pack-progress';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { ContentGameProvider } from '@product/puzzle-draft-client/game-context';
import { PuzzlePacksLibraryProvider } from '@product/puzzle-draft-client/puzzle-packs-library-context';
import { SpaceOpenRoomsStoreProvider } from '@product/spaces-client/space-open-rooms-store';
import { SpaceRoomProvider } from '@product/spaces-client/space-room-context';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { cleanup, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { packFixture } from './puzzle-pack-replay-fixture';
import { VIEW } from './puzzle-packs-library-fixtures';

afterEach(cleanup);

const day = (days: number) => (FIRST_DAILY_DAY + days) * UTC_DAY_MS;
const gameId = 'puzzle-game';

const game: PuzzlePacks = {
  rulesVersion: 1,
  daily: [{ firstNumber: 1, puzzleIds: ['one', 'two'] }],
  rules: {
    initial: () => ({ accepted: true, state: 'start' }),
    validateDefinition: () => ({ valid: true }),
    validateState: () => ({ valid: true }),
    complete: (_, state) => state === 'done',
    apply: () => ({ accepted: true, state: 'done' }),
  },
};

const editions = builtInEditions(gameId, game, [
  {
    id: 'count',
    title: 'Numbers',
    description: '',
    puzzles: ['One', 'Two'].map((title) => ({
      id: title.toLowerCase(),
      title,
      description: '',
      difficulty: 'Easy',
      definition: title,
      witness: [],
    })),
  },
]);

const player: ContentPlay = {
  allowed: () => true,
  starting: () => null,
  failure: () => null,
  retry: () => undefined,
  play: () => undefined,
};

const daily: PuzzlePackDailyActions = {
  standing: (today) => dailyStanding([], gameId, today, today),
  share: () => undefined,
  openArchive: () => undefined,
};

function hangingRules(prepare: () => Promise<void>) {
  const rules: GameRules = {
    id: gameId,
    recognizes: (position) => position === 'start',
    initial: () => 'start',
    play: () => null,
    replay: () => 'start',
    legal: () => [],
    canWin: () => false,
    moves: () => [],
    prepare,
  };
  return createTurnGames([{ rules, capabilities: {} }]);
}

function mountPlayPacks(prepare: () => Promise<void>) {
  const { clock, timers } = createHarnessClock({ startMs: day(1) });
  const play = () => ({ attempts: [], positions: [], completions: [] });
  const { data, context } = packFixture(gameId, game, play, () => ({
    ...editions,
    drafts: [],
  }));
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <ModerationProvider rules={shippedModerationRules()}>
        <TaskContext scope="content" viewport={{ width: 390, height: 757 }}>
          <SpaceOpenRoomsStoreProvider>
            <SpaceRoomProvider spaceId="health-space">
              <TurnGamesProvider
                rules={hangingRules(prepare)}
                presentations={[]}
              >
                <ContentGameProvider value={context}>
                  <PuzzlePacksLibraryProvider value={data}>
                    <LibraryPlayerProvider
                      value={{
                        ...player,
                        daily,
                        packIndex: () =>
                          indexPacks(data.content(), play(), {
                            owner: 'me',
                            gameId,
                            rulesVersion: game.rulesVersion,
                          }),
                      }}
                    >
                      <ContentPlayPacksView
                        view={{
                          ...VIEW,
                          published: VIEW.published,
                          renderPreview: (definition) => (
                            <Observation testId="preview">
                              {definition}
                            </Observation>
                          ),
                        }}
                      />
                    </LibraryPlayerProvider>
                  </PuzzlePacksLibraryProvider>
                </ContentGameProvider>
              </TurnGamesProvider>
            </SpaceRoomProvider>
          </SpaceOpenRoomsStoreProvider>
        </TaskContext>
      </ModerationProvider>
    </ClockProvider>
  ));
  flush();
}

// regression: health-daily-challenge-pushes-published-packs
test('published packs stay mounted while the daily card takes its reserved place', async () => {
  let release: (() => void) | undefined;
  const prepared = new Promise<void>((resolve) => {
    release = resolve;
  });
  mountPlayPacks(() => prepared);

  const published = screen.getByTestId('content-published-revision-1');
  const browse = screen.getByTestId('content-library-browse');
  expect(browse.contains(published)).toBe(true);
  expect(screen.getByTestId('puzzle-pack-daily')).toBeTruthy();
  expect(
    screen.getByTestId('puzzle-pack-daily-play').hasAttribute('disabled')
  ).toBe(true);

  release?.();
  await prepared;
  flush();

  expect(screen.getByTestId('content-published-revision-1')).toBe(published);
  expect(screen.getByTestId('content-library-browse')).toBe(browse);
  expect(
    screen.getByTestId('puzzle-pack-daily-play').hasAttribute('disabled')
  ).toBe(false);
  expect(
    screen.getByTestId('puzzle-pack-daily').compareDocumentPosition(browse) &
      Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
});

// regression: health-daily-details-fill-in-after-reserve
test('the reserved daily card keeps its details line before the puzzle is known', async () => {
  mountPlayPacks(() => new Promise(() => undefined));
  const daily = screen.getByTestId('puzzle-pack-daily');
  const details = daily.querySelector(
    '[data-testid="puzzle-pack-daily-details"]'
  );
  expect(details).not.toBeNull();
  expect(details?.textContent?.trim().length).toBeGreaterThan(0);
});
