import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  SyncEngineProvider,
  useSyncEngineInstance,
} from '@platform/sync-engine-client/sync-engine-context';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  StoryDevice,
  StoryToday,
} from '@product/game-puzzle-client/content-story-game.example';
import {
  StorySpace,
  spaceTables,
} from '@product/game-puzzle-client/content-story-space.example';
import {
  type PuzzleFeedConfigSetter,
  PuzzleFeedContext,
} from '@product/game-puzzle-client/puzzle-feed-context';
import { PuzzleGameProvider } from '@product/game-puzzle-client/puzzle-feed-game-context';
import { PuzzleFeedPlayScreen } from '@product/game-puzzle-client/puzzle-feed-play-screen';
import {
  DEFAULT_PUZZLE_FEED_CONFIG,
  type PuzzleFeedConfig,
} from '@product/game-puzzle-shared/puzzle-feed-config';
import { GameScreenProvider } from '@product/spaces-client/use-game-screen';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { createRouter, memoryHistory } from '@solidjs/router';
import { cleanup } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { type Accessor, createSignal, flush, Show } from 'solid-js';
import { PUZZLE_TURN_GAMES } from './puzzle-turn-games';

afterEach(cleanup);

const router: AppRouter = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

function SpySyncEngine(props: {
  readonly shareWaitingChanges: (() => Promise<void>) | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  const engine = useSyncEngineInstance();
  return (
    <SyncEngineProvider
      value={{ ...engine, shareWaitingChanges: props.shareWaitingChanges }}
    >
      {props.children}
    </SyncEngineProvider>
  );
}

function PuzzleProviders(props: {
  readonly config: Accessor<PuzzleFeedConfig>;
  readonly setConfig: PuzzleFeedConfigSetter;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <TurnGamesProvider rules={PUZZLE_TURN_GAMES} presentations={[]}>
      <PuzzleGameProvider gameId="puzzle-game" client={{ Board: () => null }}>
        <PuzzleFeedContext.Provider
          value={{
            config: props.config,
            setConfig: props.setConfig,
            poolReady: () => true,
            configReady: () => true,
          }}
        >
          <StorySpace state={{}}>
            <GameScreenProvider game="puzzle-game">
              {props.children}
            </GameScreenProvider>
          </StorySpace>
        </PuzzleFeedContext.Provider>
      </PuzzleGameProvider>
    </TurnGamesProvider>
  );
}

function mountScreen(shareWaitingChanges: (() => Promise<void>) | undefined) {
  const harness = createHarnessClock();
  const [shown, setShown] = createSignal(true);
  const [config, setConfig] = createSignal(DEFAULT_PUZZLE_FEED_CONFIG);
  const Router = createRouter({
    routes: [
      {
        path: '*',
        component: () => (
          <Show when={shown()}>
            <PuzzleFeedPlayScreen />
          </Show>
        ),
      },
    ],
    history: memoryHistory(),
  });
  const rendered = renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext
        scope="content"
        viewport={{ width: 390, height: 757 }}
        destination={router}
      >
        <StoryToday>
          <StoryDevice tables={spaceTables('host')}>
            <PuzzleProviders config={config} setConfig={setConfig}>
              <SpySyncEngine shareWaitingChanges={shareWaitingChanges}>
                <Router>{(route) => route.children}</Router>
              </SpySyncEngine>
            </PuzzleProviders>
          </StoryDevice>
        </StoryToday>
      </TaskContext>
    </ClockProvider>
  ));
  flush();
  return {
    updateConfig: () => {
      setConfig((prev) => ({ ...prev, autoOffset: prev.autoOffset + 50 }));
      flush();
    },
    leave: () => {
      setShown(false);
      flush();
    },
    dispose: () => {
      rendered.unmount();
    },
  };
}

test('leaving PuzzleFeedPlayScreen flushes waiting changes once, not on visit updates', () => {
  let flushes = 0;
  const view = mountScreen(async () => {
    flushes += 1;
  });
  try {
    expect(flushes).toBe(0);
    view.updateConfig();
    expect(flushes).toBe(0);
    view.leave();
    expect(flushes).toBe(1);
  } finally {
    view.dispose();
  }
  expect(flushes).toBe(1);
});

test('leaving PuzzleFeedPlayScreen tolerates engines without shareWaitingChanges', () => {
  const view = mountScreen(undefined);
  try {
    expect(() => view.leave()).not.toThrow();
  } finally {
    view.dispose();
  }
});
