import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { reachesServer } from '@platform/sync-engine-snapshots-client/sync-status';
import { useStillArriving } from '@platform/ui-semantic-client/semantic-arrival';
import {
  useLocalSearchParams,
  useNavigationState,
  useRouter,
} from '@platform/ui-semantic-client/semantic-navigation';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { LINKED_MULTIPLAYER_PARAM } from '@product/game-matchmaking-shared/multiplayer-link';
import type { PuzzleFeedClient } from '@product/game-puzzle-client/puzzle-feed-client';
import { PuzzleFrame } from '@product/game-puzzle-client/puzzle-frame';
import { ShareResult } from '@product/game-puzzle-client/share-result';
import { dailyPuzzleGameOf } from '@product/game-puzzle-daily-shared/daily-puzzle-games';
import { LINKED_DAILY_PARAM } from '@product/game-puzzle-daily-shared/daily-puzzle-link';
import { GameSessionSeatsNote } from '@product/game-session-client/game-session-seats-note';
import { useNeedForPlacedPieces } from '@product/game-session-client/game-session-server-need';
import { ResultAction } from '@product/game-ui-client/game-menu-screen';
import {
  GameDestination,
  GameHubDeck,
  GameSubject,
} from '@product/game-ui-client/game-subject';
import { LessonPlayContext } from '@product/how-to-play-client/tour';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  type QuickStart,
  QuickStartContext,
  useLessonQuickStart,
} from '@product/quick-play-client/quick-start-context';
import { SpaceOffer } from '@product/spaces-client/space-offer-context';
import {
  SPACE_GAME_PARAM,
  spaceDetailHref,
} from '@product/spaces-client/space-routes';
import { useSpaceSessionUi } from '@product/spaces-client/space-session-ui-context';
import {
  DefineBackButton,
  GameChoicesName,
} from '@product/spaces-client/spaces-nav-context';
import type {
  GameScreen,
  VisitedGameScreen,
} from '@product/spaces-client/use-game-screen';
import {
  GameScreenProvider,
  useVisitedGameScreen,
} from '@product/spaces-client/use-game-screen';
import { useModeVisit } from '@product/spaces-client/use-mode-visit';
import { useQuickStartVisit } from '@product/spaces-client/use-quick-start-visit';
import { useSpaceCan } from '@product/spaces-client/use-space-can';
import { useSpaceRoomSelector } from '@product/spaces-client/use-space-room-selector';
import { GamesRoomAttr } from '@product/spaces-shared/games';
import { useScreenPlace } from '@product/turn-game-client/use-screen-place';
import type { JSX } from '@solidjs/web';
import { createMemo, dynamicComponent, Show } from 'solid-js';
import { LessonBesidePlay, useMyLessonProgress } from './game-classroom-screen';
import type { GameClient } from './game-client';
import {
  GameHomeScreenView,
  HOW_TO_PLAY_CHOICE,
  usePresetAction,
} from './game-home-screen-view';
import {
  gameChoices,
  type Offers,
  quickStartScreen,
  sharedScreens,
  startsOnceShown,
} from './game-menu-choices';
import {
  availableMenuPlace,
  GAME_MENU_PLACES,
  type GameMenuPlace,
  useOpeningChoice,
  useSetupPresets,
} from './game-menu-places';
import { SHARED_GAME_SCREEN } from './shared-game-screens';

export { preloadPlayScreens } from './shared-game-screens';

function menuBackLabel(
  screen: string,
  gameTitle: string,
  games: string,
  syllabus: string
): string {
  if (screen === 'home') return games;
  if (screen === 'lesson') return syllabus;
  return gameTitle;
}

function openMenuPlace(
  place: GameMenuPlace,
  sharedClassroom: boolean,
  navigation: VisitedGameScreen,
  open: (place: GameMenuPlace) => void
): void {
  if (place.screen === 'how-to-play' && sharedClassroom) {
    navigation.showInRoom(SHARED_GAME_SCREEN.classroom);
    return;
  }
  open(place);
}

function useGameChoiceModel(props: {
  game: GameClient;
  offers: Offers;
  navigation: VisitedGameScreen;
}) {
  const { t } = useLingui();
  const session = useSpaceSessionUi();
  const engine = useSyncEngine();
  const leadsClassroom = useSpaceCan(
    () => session.spaceId,
    PERMISSION.spacesLeadClassroom
  );
  const sharedScreen = useSpaceRoomSelector(GamesRoomAttr.screen.from);
  const progress = useMyLessonProgress(() => props.game.shared.id);
  const nav = useScreenPlace(
    GAME_MENU_PLACES,
    () => 'open' as const,
    useNavigationState('game-menu-place')
  );
  const place = createMemo(() =>
    availableMenuPlace(nav.place(), {
      study: props.game.presentation?.Study !== undefined,
      lessons: props.game.lesson !== undefined,
    })
  );
  const choices = createMemo(() =>
    gameChoices(props.game, props.offers).map((choice) => {
      const Title = choice.title;
      const Status = choice.status;
      return {
        screen: choice.screen,
        title: <Title />,
        status: Status === undefined ? undefined : <Status />,
      };
    })
  );
  return {
    progress,
    place,
    back: () => place().screen !== 'home' && nav.back(),
    choices,
    Subtitle: dynamicComponent(() => props.game.subtitle),
    backLabel: () =>
      menuBackLabel(place().screen, props.game.title, t`Games`, t`Syllabus`),
    open: (place: GameMenuPlace) =>
      openMenuPlace(
        place,
        reachesServer(engine.status()) &&
          (leadsClassroom() || sharedScreen() === SHARED_GAME_SCREEN.classroom),
        props.navigation,
        nav.open
      ),
  };
}

function choiceKeyForPlace(place: GameMenuPlace): string {
  if (place.screen === 'study') return 'study';
  if (place.screen === 'how-to-play') return HOW_TO_PLAY_CHOICE;
  return `place:${place.screen}`;
}

type PresetChoices = ReturnType<typeof useSetupPresets>['choices'];

function GameChoices(props: {
  presets: PresetChoices;
  active: boolean;
  onChoose: (screen: string) => void;
  openAfterShowing: (choice: string, open: () => void) => void;
  game: GameClient;
  offers: Offers;
  navigation: VisitedGameScreen;
  onBackToGames: () => void;
  opening: string | undefined;
}): JSX.Element {
  const model = useGameChoiceModel(props);
  const Subtitle = model.Subtitle;
  const onOpen = (place: GameMenuPlace): void =>
    props.openAfterShowing(choiceKeyForPlace(place), () => model.open(place));
  return (
    <>
      <Show when={props.active}>
        <DefineBackButton
          onPress={() => {
            if (!model.back()) props.onBackToGames();
          }}
          label={model.backLabel()}
        />
      </Show>
      <GameHomeScreenView
        presets={props.presets()}
        title={props.game.mode?.game ?? props.game.title}
        gameId={props.game.shared.id}
        active={props.active}
        subtitle={<Subtitle />}
        Study={props.game.presentation?.Study}
        lesson={props.game.lesson}
        cues={props.game.puzzlePacks?.cues ?? props.game.presentation?.cues}
        progress={model.progress}
        choices={model.choices()}
        onChoose={props.onChoose}
        opening={props.opening}
        place={model.place()}
        onOpen={onOpen}
      />
    </>
  );
}

function useOpenLinkedMultiplayer(
  gameId: () => string,
  navigation: GameScreen,
  offered: () => boolean
): void {
  const params = useLocalSearchParams<{
    game?: string | undefined;
    multiplayer?: string | undefined;
  }>();
  const router = useRouter();
  const session = useSpaceSessionUi();
  const device = useSpaceSessionStatus();
  const visit = useModeVisit();
  const showsScreen = useSpaceCan(
    () => session.spaceId,
    PERMISSION.spacesShowScreen
  );
  let opened = false;
  createSteadyEffect(
    () => {
      const linkedGame = params()[SPACE_GAME_PARAM];
      return {
        linked:
          device?.checking !== true &&
          params()[LINKED_MULTIPLAYER_PARAM] !== undefined &&
          (linkedGame === undefined || linkedGame === gameId()) &&
          offered() &&
          showsScreen(),
        spaceId: session.spaceId,
        screen: navigation.screen(),
      };
    },
    ({ linked, spaceId, screen }) => {
      if (!linked || opened) return;
      opened = true;
      visit.openLinked(gameId(), SHARED_GAME_SCREEN.matchmakingHome);
      if (screen !== SHARED_GAME_SCREEN.matchmakingHome)
        navigation.show(SHARED_GAME_SCREEN.matchmakingHome);
      router.replace(spaceDetailHref(spaceId));
    }
  );
}

function useOpenLinkedPuzzlePackDaily(
  game: () => GameClient,
  navigation: GameScreen
): void {
  const offered = () =>
    dailyPuzzleGameOf(game().shared)?.source === 'puzzle-packs';
  const params = useLocalSearchParams<{
    game?: string | undefined;
    daily?: string | undefined;
  }>();
  const session = useSpaceSessionUi();
  const device = useSpaceSessionStatus();
  const showsScreen = useSpaceCan(
    () => session.spaceId,
    PERMISSION.spacesShowScreen
  );
  let opened: string | undefined;
  createSteadyEffect(
    () => {
      const linkedGame = params()[SPACE_GAME_PARAM];
      const mine = linkedGame === undefined || linkedGame === game().shared.id;
      const ready = device?.checking !== true && offered() && showsScreen();
      return {
        day: mine && ready ? params()[LINKED_DAILY_PARAM] : undefined,
        screen: navigation.screen(),
      };
    },
    ({ day, screen }) => {
      if (day === undefined || opened === day) return;
      opened = day;
      if (screen !== SHARED_GAME_SCREEN.puzzleDaily)
        navigation.show(SHARED_GAME_SCREEN.puzzleDaily);
    }
  );
}

const LINKED_PUZZLE_PARAM_KEY = 'puzzle';

const PUZZLE_FEED_SCREENS: ReadonlySet<string> = new Set([
  SHARED_GAME_SCREEN.puzzleFeedHome,
  SHARED_GAME_SCREEN.puzzleSprint,
  SHARED_GAME_SCREEN.puzzleSurvival,
  SHARED_GAME_SCREEN.puzzleStats,
  SHARED_GAME_SCREEN.puzzleReview,
]);

function isPuzzleFeedScreen(
  game: Pick<GameClient, 'puzzleFeed' | 'shared'>,
  screen: string
): boolean {
  if (game.puzzleFeed === undefined) return false;
  if (PUZZLE_FEED_SCREENS.has(screen)) return true;
  return (
    screen === SHARED_GAME_SCREEN.puzzleDaily &&
    dailyPuzzleGameOf(game.shared)?.source === 'puzzle-feed'
  );
}

function GameMenuActiveScreen(props: {
  readonly activeScreen: () => (() => JSX.Element) | undefined;
}): JSX.Element {
  return (
    <Show when={props.activeScreen()} keyed>
      {(Screen) => <Screen />}
    </Show>
  );
}

function GameMenuScreenSlot(props: {
  readonly game: GameClient;
  readonly inPuzzleFeed: () => boolean;
  readonly activeScreen: () => (() => JSX.Element) | undefined;
}): JSX.Element {
  const activePuzzleFeed = createMemo(() =>
    props.inPuzzleFeed() ? props.game.puzzleFeed : undefined
  );
  return (
    <Show
      when={activePuzzleFeed()}
      keyed
      fallback={<GameMenuActiveScreen activeScreen={props.activeScreen} />}
    >
      {(puzzleFeed: PuzzleFeedClient) => (
        <PuzzleFrame gameId={props.game.shared.id} puzzleFeed={puzzleFeed}>
          <GameMenuActiveScreen activeScreen={props.activeScreen} />
        </PuzzleFrame>
      )}
    </Show>
  );
}

type GameMenuProps = {
  game: GameClient;
  onBackToGames: () => void;
};

function GameMenuDeck(props: {
  presets: PresetChoices;
  readonly game: GameClient;
  readonly offers: Offers;
  readonly navigation: VisitedGameScreen;
  readonly activeScreen: () => (() => JSX.Element) | undefined;
  readonly onChoose: (screen: string) => void;
  readonly openAfterShowing: (choice: string, open: () => void) => void;
  readonly onBackToGames: () => void;
  readonly opening: string | undefined;
  readonly hasLinkedPuzzle: () => boolean;
}): JSX.Element {
  const atChoices = createMemo(() => props.activeScreen() === undefined);
  const inPuzzleFeed = createMemo(() =>
    isPuzzleFeedScreen(props.game, props.navigation.screen())
  );
  const redirectPuzzleFeed = createMemo(() =>
    !inPuzzleFeed() && props.hasLinkedPuzzle()
      ? props.game.puzzleFeed
      : undefined
  );
  return (
    <GameDestination route={props.navigation.screen()}>
      <Show when={redirectPuzzleFeed()} keyed>
        {(puzzleFeed: PuzzleFeedClient) => (
          <PuzzleFrame gameId={props.game.shared.id} puzzleFeed={puzzleFeed}>
            {null}
          </PuzzleFrame>
        )}
      </Show>
      <GameHubDeck
        paneId={`game-choices-${props.game.shared.id}`}
        showingHub={atChoices}
        hub={() => (
          <GameChoices
            presets={props.presets}
            active={atChoices()}
            onChoose={props.onChoose}
            openAfterShowing={props.openAfterShowing}
            opening={props.opening}
            game={props.game}
            offers={props.offers}
            navigation={props.navigation}
            onBackToGames={props.onBackToGames}
          />
        )}
      >
        <ResultAction value={ShareResult}>
          <GameMenuScreenSlot
            game={props.game}
            inPuzzleFeed={inPuzzleFeed}
            activeScreen={props.activeScreen}
          />
        </ResultAction>
      </GameHubDeck>
    </GameDestination>
  );
}

function useLessonStart(
  game: () => GameClient,
  navigation: VisitedGameScreen,
  quick: QuickStart
) {
  const { start, requestEasy } = useLessonQuickStart(quick);
  const offer = () => {
    const bots = game().shared.registration?.capabilities['vs-bot']?.bots;
    if (
      !bots?.difficulties.includes('easy') ||
      !game().lesson?.some((step) => step.suggest)
    )
      return null;
    return {
      resume: false,
      play: () => {
        requestEasy();
        navigation.showOwn(SHARED_GAME_SCREEN.vsBot);
      },
    };
  };
  return { start, offer };
}

function useGameMenuNavigation(game: () => GameClient) {
  const navigation = useVisitedGameScreen();
  useNeedForPlacedPieces(() => game().shared.id);
  const offers: Offers = (capability) =>
    game().shared.registration?.capabilities[capability] !== undefined;
  useOpenLinkedMultiplayer(
    () => game().shared.id,
    navigation,
    () => offers('matchmaking')
  );
  const quickStart = useQuickStartVisit({
    gameId: () => game().shared.id,
    screenFor: (kind) => quickStartScreen(game(), offers, kind),
    startsOnceShown,
    navigation,
  });
  useStillArriving(
    () =>
      quickStart.wants('computer') ||
      quickStart.wants('puzzle') ||
      quickStart.wants('person')
  );
  useOpenLinkedPuzzlePackDaily(game, navigation);
  const { opening, openAfterShowing } = useOpeningChoice(navigation.screen);
  const presets = useSetupPresets({
    game,
    screen: navigation.screen,
    linked: quickStart,
    action: usePresetAction(),
    open: (start) =>
      openAfterShowing(SHARED_GAME_SCREEN.vsBot, () => {
        start();
        navigation.show(SHARED_GAME_SCREEN.vsBot);
      }),
  });
  const onChoose = (screen: string) =>
    openAfterShowing(screen, () => navigation.show(screen));
  const screens = createMemo(
    () =>
      new Map(
        sharedScreens(game(), offers, navigation).map((entry) => [
          entry.screen,
          entry.Screen,
        ])
      )
  );
  const activeScreen = createMemo(() => screens().get(navigation.screen()));
  return {
    opening,
    openAfterShowing,
    offers,
    navigation,
    presets,
    onChoose,
    activeScreen,
  };
}

function GameMenuContent(props: { readonly menu: GameMenuProps }): JSX.Element {
  const {
    opening,
    openAfterShowing,
    offers,
    navigation,
    presets,
    onChoose,
    activeScreen,
  } = useGameMenuNavigation(() => props.menu.game);
  const practice = useLessonStart(
    () => props.menu.game,
    navigation,
    presets.quick
  );
  const params = useLocalSearchParams<{ puzzle?: string | undefined }>();
  const hasLinkedPuzzle = () => Boolean(params()[LINKED_PUZZLE_PARAM_KEY]);
  return (
    <GameSubject gameId={props.menu.game.shared.id}>
      <GameSessionSeatsNote />
      <Section purpose="stage">
        <SpaceOffer />
        <GameChoicesName name={props.menu.game.title}>
          <QuickStartContext value={practice.start}>
            <LessonPlayContext value={practice.offer()}>
              <LessonBesidePlay game={props.menu.game}>
                <GameMenuDeck
                  presets={presets.choices}
                  game={props.menu.game}
                  offers={offers}
                  navigation={navigation}
                  activeScreen={activeScreen}
                  onChoose={onChoose}
                  openAfterShowing={openAfterShowing}
                  opening={opening()}
                  hasLinkedPuzzle={hasLinkedPuzzle}
                  onBackToGames={props.menu.onBackToGames}
                />
              </LessonBesidePlay>
            </LessonPlayContext>
          </QuickStartContext>
        </GameChoicesName>
      </Section>
    </GameSubject>
  );
}

/** Shows one game and every way to start, learn or return to it. */
export function GameMenu(props: GameMenuProps): JSX.Element {
  return (
    <GameScreenProvider game={props.game.shared.id}>
      <GameMenuContent menu={props} />
    </GameScreenProvider>
  );
}
