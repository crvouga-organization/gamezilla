import { t } from '@lingui/core/macro';
import { deferredComponent } from '@platform/async-client/deferred-component';
import { Trans } from '@platform/lingui-solid-client/macro';
import type { GameCapability } from '@platform/turn-game-shared/game-rules';
import {
  PUZZLE_MODES,
  type PuzzleMode,
} from '@platform/turn-game-shared/puzzle-modes';
import { FindOpponentOffer } from '@product/game-matchmaking-client/find-opponent-offer';
import type { ContentSection } from '@product/game-puzzle-client/content-places';
import { dailyPuzzleGameOf } from '@product/game-puzzle-daily-shared/daily-puzzle-games';
import type { QuickPlayKind } from '@product/quick-play-client/quick-play-kind';
import { usePuzzleModeLabel } from '@product/spaces-client/mode-screens';
import { DefineBackButton } from '@product/spaces-client/spaces-nav-context';
import type {
  GameScreen,
  VisitedGameScreen,
} from '@product/spaces-client/use-game-screen';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { GameClassroomScreen } from './game-classroom-screen';
import type { GameClient } from './game-client';
import { GameHistoryHomeScreenView } from './game-history-home-screen-view';
import {
  DeferredDailyPuzzlePlay,
  DeferredPuzzleChallenge,
  DeferredPuzzleFeedPlay,
  MultiplayerScreen,
  PlayBotsScreen,
  PlayFriendScreen,
  SHARED_GAME_SCREEN,
} from './shared-game-screens';

const PuzzlePacksExperience = deferredComponent(
  () => import('@product/game-puzzle-client/puzzle-packs-experience'),
  'PuzzlePacksExperience'
);
const GameHistory = deferredComponent(
  () => import('@product/game-session-client/game-history'),
  'GameHistory'
);
const GameSettingsScreen = deferredComponent(
  () => import('./game-settings-screen'),
  'GameSettingsScreen'
);
const PuzzleReviewScreen = deferredComponent(
  () => import('@product/game-puzzle-client/puzzle-review-screen'),
  'PuzzleReviewScreen'
);
const PuzzleStatsScreen = deferredComponent(
  () => import('@product/game-puzzle-client/puzzle-stats-screen'),
  'PuzzleStatsScreen'
);

export type Offers = (capability: GameCapability) => boolean;

export type SharedScreen = {
  readonly screen: string;
  readonly Screen: () => JSX.Element;
};

export type GameChoiceItem = {
  readonly screen: string;
  readonly title: () => JSX.Element;
  readonly status?: (() => JSX.Element) | undefined;
};

function historyHub(game: GameClient, offers: Offers): boolean {
  return offers('history') && game.puzzleFeed !== undefined;
}

function offersTournaments(offers: Offers): boolean {
  return offers('history') && offers('vs-human');
}

export function sharedScreens(
  game: GameClient,
  offers: Offers,
  navigation: VisitedGameScreen
): readonly SharedScreen[] {
  const back = navigation.showChoices;
  const toHub = () => navigation.show(SHARED_GAME_SCREEN.historyHome);
  return [
    ...playScreens(game, offers, navigation),
    ...puzzlePacksScreens(game, navigation),
    ...(game.puzzleFeed === undefined
      ? []
      : puzzleScreens(game, historyHub(game, offers), toHub, back)),
    ...(offersTournaments(offers)
      ? [
          {
            screen: SHARED_GAME_SCREEN.tournaments,
            Screen: () => (
              <GameHistory
                tournaments
                gameId={game.shared.id}
                onPlayFriends={() =>
                  navigation.show(SHARED_GAME_SCREEN.vsHuman)
                }
                onBack={navigation.showChoices}
              />
            ),
          },
        ]
      : []),
    ...historyScreens(game, offers, navigation),
    ...settingsScreen(game, back),
    ...classroomScreen(game, navigation),
  ];
}

function matchmakingScreen(
  game: GameClient,
  navigation: VisitedGameScreen
): SharedScreen {
  const back = navigation.showChoices;
  return {
    screen: SHARED_GAME_SCREEN.matchmakingHome,
    Screen: () => (
      <MultiplayerScreen
        gameId={game.shared.id}
        title={game.title}
        onBack={back}
        onBackFromBoard={navigation.backFromBoard}
      />
    ),
  };
}

function playScreens(
  game: GameClient,
  offers: Offers,
  navigation: VisitedGameScreen
): readonly SharedScreen[] {
  const back = navigation.showChoices;
  const id = game.shared.id;
  const history = offers('history')
    ? () => navigation.showOwn(SHARED_GAME_SCREEN.historyHome)
    : undefined;
  const standings = offersTournaments(offers)
    ? () => navigation.showOwn(SHARED_GAME_SCREEN.tournaments)
    : undefined;
  return [
    ...(offers('matchmaking') ? [matchmakingScreen(game, navigation)] : []),
    ...(offers('vs-human')
      ? [
          {
            screen: SHARED_GAME_SCREEN.vsHuman,
            Screen: () => (
              <PlayFriendScreen
                gameId={id}
                title={game.title}
                onBack={back}
                onBackFromBoard={navigation.backFromBoard}
                onHistory={history}
                onStandings={standings}
              />
            ),
          },
        ]
      : []),
    ...(offers('vs-bot')
      ? [
          {
            screen: SHARED_GAME_SCREEN.vsBot,
            Screen: () => (
              <PlayBotsScreen
                gameId={id}
                title={game.title}
                onBack={back}
                onBackFromBoard={navigation.backFromBoard}
                onHistory={history}
              />
            ),
          },
        ]
      : []),
  ];
}

function puzzlePacksScreens(
  game: GameClient,
  navigation: VisitedGameScreen
): readonly SharedScreen[] {
  const content = game.shared.puzzlePacks;
  const puzzlePacksClient = game.puzzlePacks;
  if (puzzlePacksClient === undefined || content === undefined) return [];
  const id = game.shared.id;
  return puzzlePackSections(game).map(({ screen, section }) => ({
    screen,
    Screen: () => (
      <PuzzlePacksExperience
        gameId={id}
        title={game.title}
        content={content}
        client={puzzlePacksClient}
        section={section}
        onOpenPacks={() => navigation.show(SHARED_GAME_SCREEN.puzzlePacksHome)}
        onBack={navigation.showChoices}
      />
    ),
  }));
}

function puzzlePackSections(
  game: GameClient
): readonly { screen: string; section: ContentSection }[] {
  return [
    { screen: SHARED_GAME_SCREEN.puzzlePacksHome, section: 'play' },
    ...(dailyPuzzleGameOf(game.shared)?.source === 'puzzle-packs'
      ? [{ screen: SHARED_GAME_SCREEN.puzzleDaily, section: 'daily' as const }]
      : []),
    { screen: SHARED_GAME_SCREEN.puzzleBuildHome, section: 'build' },
    ...(hasPuzzlePacksHistory(game)
      ? [
          {
            screen: SHARED_GAME_SCREEN.puzzleHistoryHome,
            section: 'history' as const,
          },
        ]
      : []),
  ];
}

function hasPuzzlePacksHistory(game: GameClient): boolean {
  return game.puzzlePacks !== undefined && game.puzzleFeed === undefined;
}

function historyScreens(
  game: GameClient,
  offers: Offers,
  navigation: GameScreen
): readonly SharedScreen[] {
  if (!offers('history')) return [];
  const extra = game.importedHistory;
  const Screen = () => {
    const [opened, setOpened] = createSignal(false);
    const actions = () => (
      <GameHistoryHomeScreenView
        onOpen={game.puzzleFeed ? navigation.show : undefined}
        imports={extra && { label: extra.label(), open: () => setOpened(true) }}
      />
    );
    const back = () => setOpened(false);
    return (
      <Show
        when={opened() && extra}
        keyed
        fallback={
          <GameHistory
            onPlayFriends={() => navigation.show(SHARED_GAME_SCREEN.vsHuman)}
            gameId={game.shared.id}
            onBack={navigation.showChoices}
            puzzleStats={game.puzzleFeed || extra ? actions : undefined}
          />
        }
      >
        {(history) => (
          <>
            <DefineBackButton label={t`History`} onPress={back} />
            <history.Screen />
          </>
        )}
      </Show>
    );
  };
  return [
    { screen: SHARED_GAME_SCREEN.historyHome, Screen },
    ...(game.puzzleFeed
      ? [{ screen: SHARED_GAME_SCREEN.historyGames, Screen }]
      : []),
  ];
}

function classroomScreen(
  game: GameClient,
  navigation: VisitedGameScreen
): readonly SharedScreen[] {
  const lesson = game.lesson;
  if (lesson === undefined) return [];
  const Summary = game.subtitle;
  return [
    {
      screen: SHARED_GAME_SCREEN.classroom,
      Screen: () => (
        <GameClassroomScreen
          gameId={game.shared.id}
          title={game.title}
          summary={<Summary />}
          lesson={lesson}
          cues={game.puzzlePacks?.cues ?? game.presentation?.cues}
          onBack={navigation.showChoices}
          onBackFromBoard={navigation.backFromBoard}
        />
      ),
    },
  ];
}

function settingsScreen(
  game: GameClient,
  back: () => void
): readonly SharedScreen[] {
  const settings = game.settings;
  if (settings === undefined) return [];
  return [
    {
      screen: SHARED_GAME_SCREEN.settings,
      Screen: () => (
        <GameSettingsScreen
          gameId={game.shared.id}
          settings={settings}
          onBack={back}
        />
      ),
    },
  ];
}

const challengeScreen = {
  sprint: SHARED_GAME_SCREEN.puzzleSprint,
  survival: SHARED_GAME_SCREEN.puzzleSurvival,
};

function puzzleScreens(
  game: GameClient,
  hub: boolean,
  toHub: () => void,
  back: () => void
): SharedScreen[] {
  return [
    {
      screen: SHARED_GAME_SCREEN.puzzleFeedHome,
      Screen: DeferredPuzzleFeedPlay,
    },
    ...(dailyPuzzleGameOf(game.shared)?.source === 'puzzle-feed'
      ? [
          {
            screen: SHARED_GAME_SCREEN.puzzleDaily,
            Screen: DeferredDailyPuzzlePlay,
          },
        ]
      : []),
    ...PUZZLE_MODES.challenges.map((mode) => ({
      screen: challengeScreen[mode],
      Screen: () => <DeferredPuzzleChallenge mode={mode} onExit={back} />,
    })),
    {
      screen: SHARED_GAME_SCREEN.puzzleStats,
      Screen: () =>
        hub ? (
          <PuzzleStatsScreen onBack={toHub} backLabel={t`History and stats`} />
        ) : (
          <PuzzleStatsScreen />
        ),
    },
    { screen: SHARED_GAME_SCREEN.puzzleReview, Screen: PuzzleReviewScreen },
  ];
}

function historyChoice(game: GameClient, offers: Offers): GameChoiceItem[] {
  if (historyHub(game, offers))
    return [
      {
        screen: SHARED_GAME_SCREEN.historyHome,
        title: () => <Trans>History and stats</Trans>,
      },
    ];
  const choices: GameChoiceItem[] = [];
  const matchHistory = offers('history');
  if (matchHistory)
    choices.push({
      screen: SHARED_GAME_SCREEN.historyHome,
      title: () => <Trans>History and stats</Trans>,
    });
  if (hasPuzzlePacksHistory(game))
    choices.push({
      screen: SHARED_GAME_SCREEN.puzzleHistoryHome,
      title: () =>
        matchHistory ? (
          <Trans>Puzzle history</Trans>
        ) : (
          <Trans>History and stats</Trans>
        ),
    });
  if (game.puzzleFeed !== undefined)
    choices.push({
      screen: SHARED_GAME_SCREEN.puzzleStats,
      title: () => <Trans>History and stats</Trans>,
    });
  return choices;
}

function matchmakingChoice(game: GameClient, offers: Offers): GameChoiceItem[] {
  if (!offers('matchmaking')) return [];
  return [
    {
      screen: SHARED_GAME_SCREEN.matchmakingHome,
      title: () => <Trans>Find a match</Trans>,
      status: () => (
        <FindOpponentOffer gameId={game.shared.id}>
          {undefined}
        </FindOpponentOffer>
      ),
    },
  ];
}

function playChoices(game: GameClient, offers: Offers): GameChoiceItem[] {
  return [
    ...matchmakingChoice(game, offers),
    ...(offers('vs-human')
      ? [
          {
            screen: SHARED_GAME_SCREEN.vsHuman,
            title: () => <Trans>Play with friends</Trans>,
          },
        ]
      : []),
    ...(offers('vs-bot')
      ? [
          {
            screen: SHARED_GAME_SCREEN.vsBot,
            title: () => <Trans>Play against bots</Trans>,
          },
        ]
      : []),
    ...(offersTournaments(offers)
      ? [
          {
            screen: SHARED_GAME_SCREEN.tournaments,
            title: () => <Trans>Tournaments</Trans>,
          },
        ]
      : []),
  ];
}

function PuzzleModeTitle(props: { mode: PuzzleMode }): JSX.Element {
  const label = usePuzzleModeLabel();
  return <>{label(props.mode)}</>;
}

function puzzleChoices(game: GameClient): GameChoiceItem[] {
  return [
    ...(game.puzzlePacks === undefined
      ? []
      : [
          {
            screen: SHARED_GAME_SCREEN.puzzlePacksHome,
            title: () => <PuzzleModeTitle mode="puzzle-packs" />,
          },
          {
            screen: SHARED_GAME_SCREEN.puzzleBuildHome,
            title: () => <Trans>Create puzzles</Trans>,
          },
        ]),
    ...(game.puzzleFeed === undefined
      ? []
      : [
          {
            screen: SHARED_GAME_SCREEN.puzzleFeedHome,
            title: () => <PuzzleModeTitle mode="puzzle-feed" />,
          },
        ]),
    ...(dailyPuzzleGameOf(game.shared) === null
      ? []
      : [
          {
            screen: SHARED_GAME_SCREEN.puzzleDaily,
            title: () => <Trans>Daily Puzzle</Trans>,
          },
        ]),
    ...(game.puzzleFeed === undefined
      ? []
      : PUZZLE_MODES.challenges.map((mode) => ({
          screen: challengeScreen[mode],
          title: () => <PuzzleModeTitle mode={mode} />,
        }))),
  ];
}

function sharedChoices(game: GameClient, offers: Offers): GameChoiceItem[] {
  return [
    ...playChoices(game, offers),
    ...puzzleChoices(game),
    ...historyChoice(game, offers),
  ];
}

export function gameChoices(
  game: GameClient,
  offers: Offers
): GameChoiceItem[] {
  return [
    ...sharedChoices(game, offers),
    ...(game.settings === undefined
      ? []
      : [
          {
            screen: SHARED_GAME_SCREEN.settings,
            title: () => <Trans>Settings</Trans>,
          },
        ]),
  ];
}

export function quickStartScreen(
  game: Pick<GameClient, 'puzzleFeed' | 'puzzlePacks'>,
  offers: Offers,
  kind: QuickPlayKind
): string | undefined {
  switch (kind) {
    case 'computer':
      return offers('vs-bot') ? SHARED_GAME_SCREEN.vsBot : undefined;
    case 'person':
      return offers('matchmaking')
        ? SHARED_GAME_SCREEN.matchmakingHome
        : undefined;
    case 'puzzle':
      if (game.puzzleFeed !== undefined)
        return SHARED_GAME_SCREEN.puzzleFeedHome;
      return game.puzzlePacks === undefined
        ? undefined
        : SHARED_GAME_SCREEN.puzzlePacksHome;
  }
}

export function startsOnceShown(screen: string): boolean {
  return (
    screen === SHARED_GAME_SCREEN.vsBot ||
    screen === SHARED_GAME_SCREEN.puzzlePacksHome
  );
}
