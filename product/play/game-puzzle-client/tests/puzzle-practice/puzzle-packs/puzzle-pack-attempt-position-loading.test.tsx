import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  attemptIdOf,
  playedPuzzles,
} from '@product/game-puzzle-client/content-story-attempts.example';
import { shippedEdition } from '@product/game-puzzle-client/content-story-editions.example';
import { StoryPuzzleGame } from '@product/game-puzzle-client/content-story-game.example';
import { PuzzlePackAttemptScreen } from '@product/game-puzzle-client/puzzle-pack-attempt-screen';
import type { AttemptLibrary } from '@product/game-puzzle-shared/attempt-library';
import {
  PuzzlePacksLibraryProvider,
  usePuzzlePacksLibraryState,
} from '@product/puzzle-draft-client/puzzle-packs-library-context';
import { cleanup, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const FIVE = shippedEdition('Count to 5');
const PACK = shippedEdition('First counts').id;

const router: AppRouter = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

function ReactivePlay(props: {
  readonly play: () => AttemptLibrary;
  readonly children: JSX.Element;
}): JSX.Element {
  const outer = usePuzzlePacksLibraryState();
  return (
    <PuzzlePacksLibraryProvider value={{ ...outer, play: props.play }}>
      {props.children}
    </PuzzlePacksLibraryProvider>
  );
}

test('PuzzlePackAttemptScreen stays loading while an opened attempt only has an empty sibling-head position placeholder', () => {
  const full = playedPuzzles([{ source: FIVE, pack: PACK, counts: [0, 2] }]);
  const attemptId = attemptIdOf(FIVE);
  const headOnly: AttemptLibrary = {
    ...full,
    positions: full.positions.map((position) => ({
      ...position,
      history: '',
    })),
  };
  const [play, setPlay] = createSignal<AttemptLibrary>(headOnly);
  const harness = createHarnessClock();

  renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext
        scope="workspace"
        viewport={{ width: 390, height: 757 }}
        destination={router}
      >
        <StoryPuzzleGame
          play={headOnly}
          subject={{ kind: 'attempt', attemptId }}
          open={() => undefined}
        >
          {() => (
            <ReactivePlay play={play}>
              <PuzzlePackAttemptScreen attemptId={attemptId} />
            </ReactivePlay>
          )}
        </StoryPuzzleGame>
      </TaskContext>
    </ClockProvider>
  ));

  expect(document.querySelector('[data-component="LoadingState"]')).not.toBe(
    null
  );
  expect(screen.queryByTestId('content-attempt')).toBeNull();

  setPlay(full);
  flush();

  expect(document.querySelector('[data-component="LoadingState"]')).toBeNull();
  expect(screen.getByTestId('content-attempt')).toBeDefined();
});
