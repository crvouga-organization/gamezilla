import { afterEach, expect, test } from 'bun:test';
import { ContentAttemptScreen } from '@libs/game-puzzle-client-ts/content-attempt-screen';
import {
  attemptIdOf,
  playedPuzzles,
} from '@libs/game-puzzle-client-ts/content-story-attempts.example';
import { shippedEdition } from '@libs/game-puzzle-client-ts/content-story-editions.example';
import { StoryPuzzleGame } from '@libs/game-puzzle-client-ts/content-story-game.example';
import type { AttemptLibrary } from '@libs/game-puzzle-shared-ts/attempt-library';
import {
  ContentLibraryProvider,
  useContentLibraryState,
} from '@libs/puzzle-draft-client-ts/library-context';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import type { AppRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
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
  const outer = useContentLibraryState();
  return (
    <ContentLibraryProvider value={{ ...outer, play: props.play }}>
      {props.children}
    </ContentLibraryProvider>
  );
}

test('ContentAttemptScreen stays loading while an opened attempt only has an empty sibling-head position placeholder', () => {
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
              <ContentAttemptScreen attemptId={attemptId} />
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
