import { LINKED_MULTIPLAYER_PARAM } from '@libs/game-matchmaking-shared-ts/multiplayer-link';
import type { GamePuzzlesClient } from '@libs/game-puzzle-client-ts/puzzle-client';
import { PuzzleFrame } from '@libs/game-puzzle-client-ts/puzzle-frame';
import { LINKED_DAILY_PARAM } from '@libs/game-puzzle-daily-shared-ts/daily-puzzle-link';
import { GameSessionSeatsNote } from '@libs/game-session-client-ts/game-session-seats-note';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { QuickStartContext } from '@libs/quick-play-client-ts/quick-start-context';
import { SpaceOffer } from '@libs/spaces-client-ts/space-offer-context';
import {
  SPACE_GAME_PARAM,
  spaceDetailHref,
} from '@libs/spaces-client-ts/space-routes';
import { useSpaceSessionUi } from '@libs/spaces-client-ts/space-session-ui-context';
import {
  DefineBackButton,
  GameChoicesName,
} from '@libs/spaces-client-ts/spaces-nav-context';
import type {
  GameScreen,
  VisitedGameScreen,
} from '@libs/spaces-client-ts/use-game-screen';
import {
  GameScreenProvider,
  useVisitedGameScreen,
} from '@libs/spaces-client-ts/use-game-screen';
import { useModeVisit } from '@libs/spaces-client-ts/use-mode-visit';
import { useQuickStartVisit } from '@libs/spaces-client-ts/use-quick-start-visit';
import { useSpaceCan } from '@libs/spaces-client-ts/use-space-can';
import { useSpaceRoomSelector } from '@libs/spaces-client-ts/use-space-room-selector';
import { GamesRoomAttr } from '@libs/spaces-shared-ts/games';
import { useShownChoice } from '@pkgs/clock-client-ts/solid';
import {
  GameDestination,
  GameHubDeck,
  GameSubject,
} from '@pkgs/game-ui-client-ts/game-subject';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { useScreenPlace } from '@pkgs/turn-game-client-ts/use-screen-place';
import { gameSides } from '@pkgs/turn-game-shared-ts/game-rules';
import {
  useLocalSearchParams,
  useNavigationState,
  useRouter,
} from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, dynamicComponent, Show } from 'solid-js';
import { LessonBesidePlay, useMyLessonProgress } from './game-classroom-screen';
import type { GameClient } from './game-client';
import {
  GameHomeScreenView,
  HOW_TO_PLAY_CHOICE,
} from './game-home-screen-view';
import {
  gameChoices,
  type Offers,
  quickStartScreen,
  sharedScreens,
  startsOnceShown,
} from './game-menu-choices';
import { GAME_MENU_PLACES, type GameMenuPlace } from './game-menu-places';
import { SHARED_GAME_SCREEN } from './shared-game-screens';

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

function seats(game: GameClient): number | undefined {
  const registration = game.shared.registration;
  return registration === undefined
    ? undefined
    : gameSides(registration.rules).length;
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
    nav,
    choices,
    Subtitle: dynamicComponent(() => props.game.subtitle),
    backLabel: () =>
      menuBackLabel(
        nav.place().screen,
        props.game.title,
        t`Games`,
        t`Syllabus`
      ),
    open: (place: GameMenuPlace) =>
      openMenuPlace(
        place,
        engine.status().online &&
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

function GameChoices(props: {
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
            if (!model.nav.back()) props.onBackToGames();
          }}
          label={model.backLabel()}
        />
      </Show>
      <GameHomeScreenView
        title={props.game.mode?.game ?? props.game.title}
        gameId={props.game.shared.id}
        active={props.active}
        subtitle={<Subtitle />}
        players={seats(props.game)}
        Study={props.game.presentation?.Study}
        lesson={props.game.lesson}
        cues={props.game.puzzleContent?.cues ?? props.game.presentation?.cues}
        progress={model.progress}
        choices={model.choices()}
        onChoose={props.onChoose}
        opening={props.opening}
        place={model.nav.place()}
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
  createEffect(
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

function useOpenLinkedDaily(
  game: () => GameClient,
  navigation: GameScreen
): void {
  const offered = () =>
    game().puzzles === undefined &&
    game().shared.puzzleContent?.daily !== undefined;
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
  createEffect(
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
      if (screen !== SHARED_GAME_SCREEN.puzzlePacksHome)
        navigation.show(SHARED_GAME_SCREEN.puzzlePacksHome);
    }
  );
}

function GameFrame(props: {
  game: GameClient;
  children: JSX.Element;
}): JSX.Element {
  return (
    <Show when={props.game.puzzles} keyed fallback={props.children}>
      {(puzzles: GamePuzzlesClient) => (
        <PuzzleFrame gameId={props.game.shared.id} puzzles={puzzles}>
          {props.children}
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
  readonly game: GameClient;
  readonly offers: Offers;
  readonly navigation: VisitedGameScreen;
  readonly activeScreen: () => (() => JSX.Element) | undefined;
  readonly onChoose: (screen: string) => void;
  readonly openAfterShowing: (choice: string, open: () => void) => void;
  readonly onBackToGames: () => void;
  readonly opening: string | undefined;
}): JSX.Element {
  const atChoices = createMemo(() => props.activeScreen() === undefined);
  return (
    <GameDestination route={props.navigation.screen()}>
      <GameHubDeck
        paneId={`game-choices-${props.game.shared.id}`}
        showingHub={atChoices}
        hub={() => (
          <GameChoices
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
        <Show when={props.activeScreen()} keyed>
          {(Screen) => <Screen />}
        </Show>
      </GameHubDeck>
    </GameDestination>
  );
}

function GameMenuContent(props: { readonly menu: GameMenuProps }): JSX.Element {
  const navigation = useVisitedGameScreen();
  const offers: Offers = (capability) =>
    props.menu.game.shared.registration?.capabilities[capability] !== undefined;
  useOpenLinkedMultiplayer(
    () => props.menu.game.shared.id,
    navigation,
    () => offers('matchmaking')
  );
  const quickStart = useQuickStartVisit({
    gameId: () => props.menu.game.shared.id,
    screenFor: (kind) => quickStartScreen(props.menu.game, offers, kind),
    startsOnceShown,
    navigation,
  });
  useOpenLinkedDaily(() => props.menu.game, navigation);
  const { opening, openAfterShowing } = useShownChoice();
  const onChoose = (screen: string) =>
    openAfterShowing(screen, () => navigation.show(screen));
  const screens = createMemo(
    () =>
      new Map(
        sharedScreens(props.menu.game, offers, navigation).map((entry) => [
          entry.screen,
          entry.Screen,
        ])
      )
  );
  const activeScreen = createMemo(() => screens().get(navigation.screen()));
  return (
    <GameSubject gameId={props.menu.game.shared.id}>
      <GameFrame game={props.menu.game}>
        <GameSessionSeatsNote />
        <Section purpose="stage">
          <SpaceOffer />
          <GameChoicesName name={props.menu.game.title}>
            <QuickStartContext value={quickStart}>
              <LessonBesidePlay game={props.menu.game}>
                <GameMenuDeck
                  game={props.menu.game}
                  offers={offers}
                  navigation={navigation}
                  activeScreen={activeScreen}
                  onChoose={onChoose}
                  openAfterShowing={openAfterShowing}
                  opening={opening()}
                  onBackToGames={props.menu.onBackToGames}
                />
              </LessonBesidePlay>
            </QuickStartContext>
          </GameChoicesName>
        </Section>
      </GameFrame>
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
