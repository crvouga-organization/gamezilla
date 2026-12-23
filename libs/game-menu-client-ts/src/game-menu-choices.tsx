import { FindOpponentOffer } from '@libs/game-matchmaking-client-ts/find-opponent-offer';
import type { ContentSection } from '@libs/game-puzzle-client-ts/content-places';
import { PuzzlePlayScreen } from '@libs/game-puzzle-client-ts/puzzle-play-screen';
import { PlayBotsScreen } from '@libs/game-session-client-ts/play-bots-screen';
import { PlayFriendScreen } from '@libs/game-session-client-ts/play-friend-screen';
import type { QuickPlayKind } from '@libs/quick-play-client-ts/quick-play-kind';
import type {
  GameScreen,
  VisitedGameScreen,
} from '@libs/spaces-client-ts/use-game-screen';
import { t } from '@lingui/core/macro';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import type { GameCapability } from '@pkgs/turn-game-shared-ts/game-rules';
import type { JSX } from '@solidjs/web';
import { GameClassroomScreen } from './game-classroom-screen';
import type { GameClient } from './game-client';
import { GameHistoryHomeScreen } from './game-history-home-screen';
import { MultiplayerScreen, SHARED_GAME_SCREEN } from './shared-game-screens';

const ContentExperience = deferredComponent(
  () => import('@libs/game-puzzle-client-ts/content-experience'),
  'ContentExperience'
);
const GameHistory = deferredComponent(
  () => import('@libs/game-session-client-ts/game-history'),
  'GameHistory'
);
const GameSettingsScreen = deferredComponent(
  () => import('./game-settings-screen'),
  'GameSettingsScreen'
);
const PuzzleReviewScreen = deferredComponent(
  () => import('@libs/game-puzzle-client-ts/puzzle-review-screen'),
  'PuzzleReviewScreen'
);
const PuzzleStatsScreen = deferredComponent(
  () => import('@libs/game-puzzle-client-ts/puzzle-stats-screen'),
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
  return offers('history') && game.puzzles !== undefined;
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
    ...contentSharedScreens(game, navigation),
    ...(game.puzzles === undefined
      ? []
      : puzzleScreens(historyHub(game, offers), toHub)),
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
    ? () => navigation.showOwn(gameHistoryScreen(historyHub(game, offers)))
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

function contentSharedScreens(
  game: GameClient,
  navigation: VisitedGameScreen
): readonly SharedScreen[] {
  const content = game.shared.puzzleContent;
  const contentClient = game.puzzleContent;
  if (contentClient === undefined || content === undefined) return [];
  const id = game.shared.id;
  return contentScreens(game).map(({ screen, section }) => ({
    screen,
    Screen: () => (
      <ContentExperience
        gameId={id}
        title={game.title}
        content={content}
        client={contentClient}
        section={section}
        onOpenPacks={() => navigation.show(SHARED_GAME_SCREEN.puzzlePacksHome)}
        onBack={navigation.showChoices}
      />
    ),
  }));
}

function contentScreens(
  game: GameClient
): readonly { screen: string; section: ContentSection }[] {
  return [
    { screen: SHARED_GAME_SCREEN.puzzlePacksHome, section: 'play' },
    { screen: SHARED_GAME_SCREEN.puzzleBuildHome, section: 'build' },
    ...(contentHistory(game)
      ? [
          {
            screen: SHARED_GAME_SCREEN.puzzleHistoryHome,
            section: 'history' as const,
          },
        ]
      : []),
  ];
}

function contentHistory(game: GameClient): boolean {
  return game.puzzleContent !== undefined && game.puzzles === undefined;
}

function gameHistoryScreen(hub: boolean) {
  return hub ? SHARED_GAME_SCREEN.historyGames : SHARED_GAME_SCREEN.historyHome;
}

function historyScreens(
  game: GameClient,
  offers: Offers,
  navigation: GameScreen
): readonly SharedScreen[] {
  if (!offers('history')) return [];
  const id = game.shared.id;
  if (!historyHub(game, offers))
    return [
      {
        screen: SHARED_GAME_SCREEN.historyHome,
        Screen: () => (
          <GameHistory
            onPlayFriends={() => navigation.show(SHARED_GAME_SCREEN.vsHuman)}
            gameId={id}
            onBack={navigation.showChoices}
          />
        ),
      },
    ];
  return [
    {
      screen: SHARED_GAME_SCREEN.historyHome,
      Screen: () => (
        <GameHistoryHomeScreen
          onOpen={navigation.show}
          onBack={navigation.showChoices}
        />
      ),
    },
    {
      screen: SHARED_GAME_SCREEN.historyGames,
      Screen: () => (
        <GameHistory
          onPlayFriends={() => navigation.show(SHARED_GAME_SCREEN.vsHuman)}
          gameId={id}
          onBack={() => navigation.show(SHARED_GAME_SCREEN.historyHome)}
          backLabel={t`History and stats`}
        />
      ),
    },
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
          cues={game.puzzleContent?.cues ?? game.presentation?.cues}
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

function puzzleScreens(hub: boolean, toHub: () => void): SharedScreen[] {
  return [
    {
      screen: SHARED_GAME_SCREEN.puzzlesHome,
      Screen: PuzzlePlayScreen,
    },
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
  if (contentHistory(game))
    choices.push({
      screen: SHARED_GAME_SCREEN.puzzleHistoryHome,
      title: () =>
        matchHistory ? (
          <Trans>Puzzle history</Trans>
        ) : (
          <Trans>History and stats</Trans>
        ),
    });
  if (game.puzzles !== undefined)
    choices.push({
      screen: SHARED_GAME_SCREEN.puzzleStats,
      title: () => <Trans>History and stats</Trans>,
    });
  return choices;
}

function matchmakingChoice(offers: Offers): GameChoiceItem[] {
  if (!offers('matchmaking')) return [];
  return [
    {
      screen: SHARED_GAME_SCREEN.matchmakingHome,
      title: () => <Trans>Find a match</Trans>,
      status: () => <FindOpponentOffer>{undefined}</FindOpponentOffer>,
    },
  ];
}

function playChoices(offers: Offers): GameChoiceItem[] {
  return [
    ...matchmakingChoice(offers),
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

function puzzleChoices(game: GameClient): GameChoiceItem[] {
  return [
    ...(game.puzzleContent === undefined
      ? []
      : [
          {
            screen: SHARED_GAME_SCREEN.puzzlePacksHome,
            title: () => <Trans>Solve puzzles</Trans>,
          },
          {
            screen: SHARED_GAME_SCREEN.puzzleBuildHome,
            title: () => <Trans>Create puzzles</Trans>,
          },
        ]),
    ...(game.puzzles === undefined
      ? []
      : [
          {
            screen: SHARED_GAME_SCREEN.puzzlesHome,
            title: () => <Trans>Solve rated puzzles</Trans>,
          },
        ]),
  ];
}

function sharedChoices(game: GameClient, offers: Offers): GameChoiceItem[] {
  return [
    ...playChoices(offers),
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
  game: Pick<GameClient, 'puzzles' | 'puzzleContent'>,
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
      if (game.puzzles !== undefined) return SHARED_GAME_SCREEN.puzzlesHome;
      return game.puzzleContent === undefined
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
