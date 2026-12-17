import { LINKED_MULTIPLAYER_PARAM } from '@libs/game-matchmaking-shared-ts/multiplayer-link';
import type { GamePuzzlesClient } from '@libs/game-puzzle-client-ts/puzzle-client';
import { PuzzleFrame } from '@libs/game-puzzle-client-ts/puzzle-frame';
import { GameSessionSeatsNote } from '@libs/game-session-client-ts/game-session-seats-note';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import {
  GameLaunchContext,
  GameSetupModeContext,
} from '@libs/spaces-client-ts/game-setup-mode';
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
import { useSpaceCan } from '@libs/spaces-client-ts/use-space-can';
import { useSpaceRoomSelector } from '@libs/spaces-client-ts/use-space-room-selector';
import { GamesRoomAttr } from '@libs/spaces-shared-ts/games';
import {
  GameDestination,
  GameHubDeck,
  GameSubject,
} from '@pkgs/game-ui-client-ts/game-subject';
import {
  afterPaint,
  useOptionalFramePort,
  useTimers,
} from '@pkgs/clock-client-ts/solid';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { useScreenPlace } from '@pkgs/turn-game-client-ts/use-screen-place';
import {
  useLocalSearchParams,
  useNavigationState,
  useRouter,
} from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import {
  createEffect,
  createMemo,
  createSignal,
  dynamicComponent,
  onCleanup,
  Show,
  untrack,
  useContext,
} from 'solid-js';
import { useMyLessonProgress } from './game-classroom-screen';
import type { GameClient } from './game-client';
import { GameHomeScreenView } from './game-home-screen-view';
import { gameChoices, type Offers, sharedScreens } from './game-menu-choices';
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
      const Caption = choice.caption;
      return { screen: choice.screen, title: <Title />, caption: <Caption /> };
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

function GameChoices(props: {
  active: boolean;
  onChoose: (screen: string, settings?: boolean) => void;
  game: GameClient;
  offers: Offers;
  navigation: VisitedGameScreen;
  onBackToGames: () => void;
  opening: string | undefined;
}): JSX.Element {
  const model = useGameChoiceModel(props);
  const Subtitle = model.Subtitle;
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
        Study={props.game.presentation?.Study}
        lesson={props.game.lesson}
        cues={props.game.puzzleContent?.cues ?? props.game.presentation?.cues}
        progress={model.progress}
        choices={model.choices()}
        onChoose={props.onChoose}
        opening={props.opening}
        place={model.nav.place()}
        onOpen={model.open}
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

function launchDestination(choice: string) {
  if (choice === 'one-device')
    return { screen: SHARED_GAME_SCREEN.vsHuman, action: 'local' as const };
  if (choice === 'room-puzzles')
    return {
      screen: SHARED_GAME_SCREEN.puzzlePacksHome,
      action: 'room' as const,
    };
  return { screen: choice, action: 'play' as const };
}

function useMenuLaunch(navigation: VisitedGameScreen, game: () => string) {
  const visit = useModeVisit();
  const setup = useContext(GameSetupModeContext);
  const session = useSpaceSessionUi();
  const canShow = useSpaceCan(
    () => session.spaceId,
    PERMISSION.spacesShowScreen
  );
  const shortcut = untrack(() => setup?.takeShortcut?.());
  let requested = shortcut
    ? { ...launchDestination(shortcut), settings: false }
    : undefined;
  const takeStart = (screen: string) => {
    const target = requested;
    requested = undefined;
    if (!target || target.screen !== screen) return undefined;
    const entry = untrack(() =>
      visit.launch(game(), screen, target.settings ? 'configure' : 'quickPlay')
    );
    return entry.startImmediately ? target.action : undefined;
  };
  const takePuzzleStart = () =>
    takeStart(SHARED_GAME_SCREEN.puzzlesHome) === 'play';
  const frame = useOptionalFramePort();
  const timers = useTimers();
  const [opening, setOpening] = createSignal<string | undefined>(undefined);
  let stop = (): void => undefined;
  onCleanup(() => stop());
  const onChoose = (screen: string, settings?: boolean) => {
    const target = launchDestination(screen);
    requested = { ...target, settings: settings === true || !canShow() };
    stop();
    setOpening(screen);
    stop = afterPaint(frame, timers, () => {
      setOpening(undefined);
      navigation.show(target.screen);
    });
  };
  return { opening, onChoose, takeStart, takePuzzleStart };
}

function GameMenuDeck(props: {
  readonly game: GameClient;
  readonly offers: Offers;
  readonly navigation: VisitedGameScreen;
  readonly activeScreen: () => (() => JSX.Element) | undefined;
  readonly onChoose: (screen: string, settings?: boolean) => void;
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
  const { opening, onChoose, takeStart, takePuzzleStart } = useMenuLaunch(
    navigation,
    () => props.menu.game.shared.id
  );
  const screens = createMemo(
    () =>
      new Map(
        sharedScreens(props.menu.game, offers, navigation, takePuzzleStart).map(
          (entry) => [entry.screen, entry.Screen]
        )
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
            <GameLaunchContext value={takeStart}>
              <GameMenuDeck
                game={props.menu.game}
                offers={offers}
                navigation={navigation}
                activeScreen={activeScreen}
                onChoose={onChoose}
                opening={opening()}
                onBackToGames={props.menu.onBackToGames}
              />
            </GameLaunchContext>
          </GameChoicesName>
        </Section>
      </GameFrame>
    </GameSubject>
  );
}

export function GameMenu(props: GameMenuProps): JSX.Element {
  return (
    <GameScreenProvider game={props.game.shared.id}>
      <GameMenuContent menu={props} />
    </GameScreenProvider>
  );
}
