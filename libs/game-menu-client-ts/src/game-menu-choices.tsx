import { FindOpponentOffer } from '@libs/game-matchmaking-client-ts/find-opponent-offer';
import MultiplayerScreen from '@libs/game-matchmaking-client-ts/multiplayer-screen';
import type { ContentSection } from '@libs/game-puzzle-client-ts/content-places';
import { PuzzlePlayScreen } from '@libs/game-puzzle-client-ts/puzzle-play-screen';
import { PuzzleReviewScreen } from '@libs/game-puzzle-client-ts/puzzle-review-screen';
import { PuzzleStatsScreen } from '@libs/game-puzzle-client-ts/puzzle-stats-screen';
import { GameHistory } from '@libs/game-session-client-ts/game-history';
import { PlayBotsScreen } from '@libs/game-session-client-ts/play-bots-screen';
import { PlayFriendScreen } from '@libs/game-session-client-ts/play-friend-screen';
import type {
  GameScreen,
  VisitedGameScreen,
} from '@libs/spaces-client-ts/use-game-screen';
import { t } from '@lingui/core/macro';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  type GameCapability,
  gameSides,
} from '@pkgs/turn-game-shared-ts/game-rules';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { GameClassroomScreen } from './game-classroom-screen';
import type { GameClient } from './game-client';
import { GameHistoryHomeScreen } from './game-history-home-screen';
import { GameSettingsScreen } from './game-settings-screen';
import { SHARED_GAME_SCREEN } from './shared-game-screens';

const ContentExperience = deferredComponent(
  () => import('@libs/game-puzzle-client-ts/content-experience'),
  'ContentExperience'
);

export type Offers = (capability: GameCapability) => boolean;

export type SharedScreen = {
  readonly screen: string;
  readonly Screen: () => JSX.Element;
};

export type GameChoiceItem = {
  readonly screen: string;
  readonly title: () => JSX.Element;
  readonly caption: () => JSX.Element;
};

function historyHub(game: GameClient, offers: Offers): boolean {
  return offers('history') && game.puzzles !== undefined;
}

export function sharedScreens(
  game: GameClient,
  offers: Offers,
  navigation: VisitedGameScreen,
  takePuzzleStart: () => boolean = () => false
): readonly SharedScreen[] {
  const back = navigation.showChoices;
  const toHub = () => navigation.show(SHARED_GAME_SCREEN.historyHome);
  return [
    ...playScreens(game, offers, navigation),
    ...contentSharedScreens(game, navigation),
    ...(game.puzzles === undefined
      ? []
      : puzzleScreens(historyHub(game, offers), toHub, takePuzzleStart)),
    ...(offers('history') && offers('vs-human')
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
  return [
    {
      screen: SHARED_GAME_SCREEN.classroom,
      Screen: () => (
        <GameClassroomScreen
          gameId={game.shared.id}
          title={game.title}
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

function puzzleScreens(
  hub: boolean,
  toHub: () => void,
  takeStart: () => boolean
): SharedScreen[] {
  return [
    {
      screen: SHARED_GAME_SCREEN.puzzlesHome,
      Screen: () => <PuzzlePlayScreen takeStart={takeStart} />,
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
        caption: () => <Trans>Your games and puzzle stats</Trans>,
      },
    ];
  const choices: GameChoiceItem[] = [];
  const matchHistory = offers('history');
  if (matchHistory)
    choices.push({
      screen: SHARED_GAME_SCREEN.historyHome,
      title: () => <Trans>History and stats</Trans>,
      caption: () => <Trans>Review your games, wins and draws</Trans>,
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
      caption: () => <Trans>Puzzles you solved and left unfinished</Trans>,
    });
  if (game.puzzles !== undefined)
    choices.push({
      screen: SHARED_GAME_SCREEN.puzzleStats,
      title: () => <Trans>History and stats</Trans>,
      caption: () => <Trans>Puzzle rating trend and game log</Trans>,
    });
  return choices;
}

function matchmakingChoice(game: GameClient, offers: Offers): GameChoiceItem[] {
  if (!offers('matchmaking')) return [];
  const name = game.title;
  const playerCount =
    game.shared.registration === undefined
      ? 1
      : gameSides(game.shared.registration.rules).length;
  return [
    {
      screen: SHARED_GAME_SCREEN.matchmakingHome,
      title: () => <Trans>Find rated match</Trans>,
      caption: () => (
        <FindOpponentOffer>
          <Show
            when={game.mode === undefined}
            fallback={<Trans>Find players for your chosen mode</Trans>}
          >
            <Show
              when={playerCount > 2}
              fallback={<Trans>Meet another {name} player</Trans>}
            >
              <Trans>
                Meet {playerCount - 1} other {name} players
              </Trans>
            </Show>
          </Show>
        </FindOpponentOffer>
      ),
    },
  ];
}

function playChoices(game: GameClient, offers: Offers): GameChoiceItem[] {
  return [
    ...(offers('vs-bot')
      ? [
          {
            screen: SHARED_GAME_SCREEN.vsBot,
            title: () => <Trans>Play against bots</Trans>,
            caption: () => <Trans>Play on your own, against a bot</Trans>,
          },
        ]
      : []),
    ...(offers('vs-human')
      ? [
          {
            screen: SHARED_GAME_SCREEN.vsHuman,
            title: () => <Trans>Play with friends</Trans>,
            caption: () => <Trans>Play the people in this space</Trans>,
          },
        ]
      : []),
    ...(offers('vs-human') &&
    game.shared.registration?.capabilities['vs-human']?.localPlayers &&
    game.shared.registration.rules.setup === undefined
      ? [
          {
            screen: 'one-device',
            title: () => <Trans>Play on one device</Trans>,
            caption: () =>
              game.shared.registration?.simulation ? (
                <Trans>Two players on this device</Trans>
              ) : (
                <Trans>Take turns on the same board</Trans>
              ),
          },
        ]
      : []),
    ...matchmakingChoice(game, offers),
    ...(offers('history') && offers('vs-human')
      ? [
          {
            screen: SHARED_GAME_SCREEN.tournaments,
            title: () => <Trans>Tournaments</Trans>,
            caption: () => (
              <Trans>Play a round robin or Swiss in this space</Trans>
            ),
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
            caption: () => <Trans>Continue or start the next puzzle</Trans>,
          },
          ...(game.puzzleContent.useRoomPack
            ? [
                {
                  screen: 'room-puzzles',
                  title: () => <Trans>Solve with friends</Trans>,
                  caption: () => <Trans>Play together in this space</Trans>,
                },
              ]
            : []),
          {
            screen: SHARED_GAME_SCREEN.puzzleBuildHome,
            title: () => <Trans>Create puzzles</Trans>,
            caption: () => <Trans>Make your own puzzles and packs</Trans>,
          },
        ]),
    ...(game.puzzles === undefined
      ? []
      : [
          {
            screen: SHARED_GAME_SCREEN.puzzlesHome,
            title: () => <Trans>Solve rated puzzles</Trans>,
            caption: () => (
              <Trans>Solve rated puzzles and climb the ladder</Trans>
            ),
          },
        ]),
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
            caption: game.settings.caption,
          },
        ]),
  ];
}
