import { t } from '@lingui/core/macro';
import { deferredComponent } from '@platform/async-client/deferred-component';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import type { PuzzleFeedClient } from '@product/game-puzzle-client/puzzle-feed-client';
import { PuzzleFrame } from '@product/game-puzzle-client/puzzle-frame';
import type { PuzzlePacksClient } from '@product/game-puzzle-client/puzzle-packs-client';
import { dailyPuzzleGameOf } from '@product/game-puzzle-daily-shared/daily-puzzle-games';
import type { AnyGameRegistration } from '@product/game-session-shared/game-definition';
import { DefineBackButton } from '@product/spaces-client/spaces-nav-context';
import type { SpaceModeNavigation } from '@product/spaces-shared/space-mode';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { createSignal, Match, Show, Switch } from 'solid-js';
import type { DailyPuzzleFacet, HistoryFacet } from './game-capabilities';
import {
  DeferredDailyPuzzlePlay,
  PuzzlePacksExperience,
  SHARED_GAME_SCREEN,
} from './shared-game-screens';

const GameHistory = deferredComponent(
  () => import('@product/game-session-client/game-history'),
  'GameHistory'
);
const PuzzleReviewScreen = deferredComponent(
  () => import('@product/game-puzzle-client/puzzle-review-screen'),
  'PuzzleReviewScreen'
);
const PuzzleStatsScreen = deferredComponent(
  () => import('@product/game-puzzle-client/puzzle-stats-screen'),
  'PuzzleStatsScreen'
);

type GameHistorySource = {
  readonly shared: AnyGameRegistration;
  readonly puzzleFeed?: PuzzleFeedClient | undefined;
  readonly puzzlePacks?: PuzzlePacksClient | undefined;
  readonly importedHistory?:
    | {
        readonly label: () => string;
        readonly Screen: () => JSX.Element;
      }
    | undefined;
};

/** Game-specific actions beside the shared list of finished games. */
export function GameHistoryHomeScreenView(props: {
  readonly onOpen: ((screen: string) => void) | undefined;
  readonly onPuzzleHistory?: (() => void) | undefined;
  readonly imports?:
    | { readonly label: string; readonly open: () => void }
    | undefined;
}): JSX.Element {
  return (
    <>
      <Show when={props.onOpen} keyed>
        {(open) => (
          <Action
            scope="item"
            purpose="support"
            label={t`Puzzle stats`}
            run={() => open(SHARED_GAME_SCREEN.puzzleStats)}
            dataSet={{
              testid: Handles.gameChoice(SHARED_GAME_SCREEN.puzzleStats),
            }}
          />
        )}
      </Show>
      <Show when={props.onPuzzleHistory} keyed>
        {(open) => (
          <Action
            scope="item"
            purpose="support"
            label={t`Puzzle history`}
            run={open}
            dataSet={{
              testid: Handles.gameChoice(SHARED_GAME_SCREEN.puzzleHistoryHome),
            }}
          />
        )}
      </Show>
      <Show when={props.imports} keyed>
        {(imports) => (
          <Action
            scope="item"
            purpose="support"
            label={imports.label}
            run={imports.open}
          />
        )}
      </Show>
    </>
  );
}

function TurnGameHistoryRoot(props: {
  readonly game: GameHistorySource;
  readonly gameId: string;
  readonly navigation: SpaceModeNavigation;
  readonly openedImport: boolean;
  readonly onOpenImport: (open: boolean) => void;
}): JSX.Element {
  const hasPacks = () =>
    props.game.shared.puzzlePacks !== undefined &&
    props.game.puzzlePacks !== undefined;
  const hasExtras = () =>
    props.game.puzzleFeed !== undefined ||
    hasPacks() ||
    props.game.importedHistory !== undefined;
  const extraActions = () => {
    const extra = props.game.importedHistory;
    return (
      <GameHistoryHomeScreenView
        onOpen={props.game.puzzleFeed ? props.navigation.show : undefined}
        onPuzzleHistory={
          hasPacks()
            ? () => props.navigation.show(SHARED_GAME_SCREEN.puzzleHistoryHome)
            : undefined
        }
        imports={
          extra && {
            label: extra.label(),
            open: () => props.onOpenImport(true),
          }
        }
      />
    );
  };
  return (
    <Show
      when={props.openedImport ? props.game.importedHistory : undefined}
      keyed
      fallback={
        <GameHistory
          gameId={props.gameId}
          onPlayFriends={() =>
            props.navigation.openMode(SHARED_GAME_SCREEN.vsHuman, props.gameId)
          }
          onBack={props.navigation.backToModes}
          puzzleStats={hasExtras() ? extraActions : undefined}
        />
      }
    >
      {(history) => (
        <>
          <DefineBackButton
            label={t`History`}
            onPress={() => props.onOpenImport(false)}
          />
          <history.Screen />
        </>
      )}
    </Show>
  );
}

function PuzzleFeedHistoryPanel(props: {
  readonly gameId: string;
  readonly puzzleFeed: PuzzleFeedClient;
  readonly screen: string;
  readonly onBack: () => void;
}): JSX.Element {
  return (
    <PuzzleFrame gameId={props.gameId} puzzleFeed={props.puzzleFeed}>
      <Show
        when={props.screen === SHARED_GAME_SCREEN.puzzleReview}
        fallback={
          <PuzzleStatsScreen
            onBack={props.onBack}
            backLabel={t`History and stats`}
          />
        }
      >
        <PuzzleReviewScreen />
      </Show>
    </PuzzleFrame>
  );
}

function readTurnGameHistoryPanels(game: GameHistorySource, screen: string) {
  const isFeed =
    screen === SHARED_GAME_SCREEN.puzzleStats ||
    screen === SHARED_GAME_SCREEN.puzzleReview;
  const content = game.shared.puzzlePacks;
  const client = game.puzzlePacks;
  return {
    feed:
      isFeed && game.puzzleFeed
        ? { screen, puzzleFeed: game.puzzleFeed }
        : null,
    packs:
      screen === SHARED_GAME_SCREEN.puzzleHistoryHome &&
      content !== undefined &&
      client !== undefined
        ? { content, client }
        : null,
  };
}

function TurnGameHistoryView(props: {
  readonly game: GameHistorySource;
  readonly gameId: string;
  readonly title: string;
  readonly navigation: SpaceModeNavigation;
}): JSX.Element {
  const [openedImport, setOpenedImport] = createSignal(false);
  const backToHistory = () =>
    props.navigation.show(SHARED_GAME_SCREEN.historyHome);
  const panels = () =>
    readTurnGameHistoryPanels(props.game, props.navigation.screen());
  return (
    <Switch
      fallback={
        <TurnGameHistoryRoot
          game={props.game}
          gameId={props.gameId}
          navigation={props.navigation}
          openedImport={openedImport()}
          onOpenImport={setOpenedImport}
        />
      }
    >
      <Match when={panels().feed} keyed>
        {(panel) => (
          <PuzzleFeedHistoryPanel
            gameId={props.gameId}
            puzzleFeed={panel.puzzleFeed}
            screen={panel.screen}
            onBack={backToHistory}
          />
        )}
      </Match>
      <Match when={panels().packs} keyed>
        {(packs) => (
          <PuzzlePacksExperience
            gameId={props.gameId}
            title={props.title}
            content={packs.content}
            client={packs.client}
            section="history"
            onOpenPacks={() =>
              props.navigation.openMode(
                SHARED_GAME_SCREEN.puzzlePacksHome,
                props.gameId
              )
            }
            onBack={backToHistory}
          />
        )}
      </Match>
    </Switch>
  );
}

export function createDailyFacet(
  game: GameHistorySource
): DailyPuzzleFacet | undefined {
  const daily = dailyPuzzleGameOf(game.shared);
  if (daily === null) return undefined;
  if (daily.source === 'puzzle-feed' && game.puzzleFeed !== undefined) {
    const puzzleFeed = game.puzzleFeed;
    return {
      Render: (props) => (
        <PuzzleFrame gameId={props.gameId} puzzleFeed={puzzleFeed}>
          <DeferredDailyPuzzlePlay />
        </PuzzleFrame>
      ),
    };
  }
  const content = game.shared.puzzlePacks;
  const client = game.puzzlePacks;
  if (
    daily.source === 'puzzle-packs' &&
    content !== undefined &&
    client !== undefined
  ) {
    return {
      Render: (props) => (
        <PuzzlePacksExperience
          gameId={props.gameId}
          title={props.title}
          content={content}
          client={client}
          section="daily"
          onOpenPacks={() =>
            props.navigation.openMode(
              SHARED_GAME_SCREEN.puzzlePacksHome,
              props.gameId
            )
          }
          onBack={props.navigation.backToModes}
        />
      ),
    };
  }
  return undefined;
}

export function createHistoryFacet(
  game: GameHistorySource
): HistoryFacet | undefined {
  const caps = game.shared.registration?.capabilities;
  if (caps?.history !== undefined) {
    return {
      Render: (props) => (
        <TurnGameHistoryView
          game={game}
          gameId={props.gameId}
          title={props.title}
          navigation={props.navigation}
        />
      ),
    };
  }
  const content = game.shared.puzzlePacks;
  const client = game.puzzlePacks;
  if (content !== undefined && client !== undefined) {
    return {
      Render: (props) => (
        <PuzzlePacksExperience
          gameId={props.gameId}
          title={props.title}
          content={content}
          client={client}
          section="history"
          onOpenPacks={() =>
            props.navigation.openMode(
              SHARED_GAME_SCREEN.puzzlePacksHome,
              props.gameId
            )
          }
          onBack={props.navigation.backToModes}
        />
      ),
    };
  }
  const feed = game.puzzleFeed;
  if (feed !== undefined) {
    return {
      Render: (props) => (
        <PuzzleFrame gameId={props.gameId} puzzleFeed={feed}>
          <Show
            when={props.navigation.screen() === SHARED_GAME_SCREEN.puzzleReview}
            fallback={<PuzzleStatsScreen />}
          >
            <PuzzleReviewScreen />
          </Show>
        </PuzzleFrame>
      ),
    };
  }
  return undefined;
}
