import { t } from '@lingui/core/macro';
import { present } from '@platform/assert-shared/present';
import { deferredComponent } from '@platform/async-client/deferred-component';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { reachesServer } from '@platform/sync-engine-snapshots-client/sync-status';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { FindOpponentOffer } from '@product/game-matchmaking-client/find-opponent-offer';
import { PuzzleFrame } from '@product/game-puzzle-client/puzzle-frame';
import { ShareResult } from '@product/game-puzzle-client/share-result';
import { GameSessionSeatsNote } from '@product/game-session-client/game-session-seats-note';
import { useNeedForPlacedPieces } from '@product/game-session-client/game-session-server-need';
import { ResultAction } from '@product/game-ui-client/game-menu-screen';
import {
  GameDestination,
  GameSubject,
} from '@product/game-ui-client/game-subject';
import {
  GameHowToPlayView,
  LessonPlayContext,
} from '@product/how-to-play-client/tour';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  GameSetupMode,
  SpaceGameSelect,
} from '@product/spaces-client/game-setup-mode';
import { SpaceOffer } from '@product/spaces-client/space-offer-context';
import { useSpaceSessionUi } from '@product/spaces-client/space-session-ui-context';
import { DefineBackButton } from '@product/spaces-client/spaces-nav-context';
import { useSpaceCan } from '@product/spaces-client/use-space-can';
import { useSpaceRoomSelector } from '@product/spaces-client/use-space-room-selector';
import { GamesRoomAttr } from '@product/spaces-shared/games';
import {
  createSpaceModeRegistry,
  type SpaceModeDefinition,
  type SpaceModeRenderProps,
} from '@product/spaces-shared/space-mode';
import { useGameCuePort } from '@product/turn-game-client/game-cue-port';
import type { JSX } from '@solidjs/web';
import { createSignal, dynamicComponent, Show } from 'solid-js';
import { GAME_CAPABILITY } from './game-capabilities';
import {
  GameClassroomScreen,
  LessonBesidePlay,
  useMyLessonProgress,
} from './game-classroom-screen';
import { PlayBotsModeScreen } from './play-bots-mode-screen';
import {
  DeferredDailyPuzzlePlay,
  DeferredPuzzleChallenge,
  DeferredPuzzleFeedPlay,
  GameSettingsScreen,
  MultiplayerScreen,
  PlayFriendScreen,
  PuzzlePacksExperience,
  preloadPlayScreens,
  SHARED_GAME_SCREEN,
} from './shared-game-screens';
import { SPACE_MODE_OUTLINE } from './space-mode-outlines';

const GameHistory = deferredComponent(
  () => import('@product/game-session-client/game-history'),
  'GameHistory'
);

function SpaceModeFrame(
  props: SpaceModeRenderProps & {
    readonly besidePlay?: boolean | undefined;
    readonly children: JSX.Element;
  }
): JSX.Element {
  useNeedForPlacedPieces(() => props.game.id);
  const lessonFacet = () =>
    props.besidePlay === true
      ? props.game.capabilities?.get(GAME_CAPABILITY.lesson)
      : undefined;
  return (
    <GameSubject gameId={props.game.id}>
      <GameSessionSeatsNote />
      <Section purpose="stage">
        <SpaceOffer />
        <LessonBesidePlay
          gameId={props.game.id}
          title={props.game.title}
          facet={lessonFacet()}
        >
          <GameDestination route={props.navigation.screen()}>
            <ResultAction value={ShareResult}>{props.children}</ResultAction>
          </GameDestination>
        </LessonBesidePlay>
      </Section>
    </GameSubject>
  );
}

function MatchmakingStatus(): JSX.Element {
  return <FindOpponentOffer />;
}

function GameModeControls(): JSX.Element {
  return (
    <>
      <SpaceGameSelect />
      <GameSetupMode />
    </>
  );
}

function useHowToPlayMode(props: SpaceModeRenderProps) {
  const facet = () =>
    present(
      props.game.capabilities?.get(GAME_CAPABILITY.lesson),
      'lesson capability'
    );
  const session = useSpaceSessionUi();
  const engine = useSyncEngine();
  const leadsClassroom = useSpaceCan(
    () => session.spaceId,
    PERMISSION.spacesLeadClassroom
  );
  const sharedScreen = useSpaceRoomSelector(GamesRoomAttr.screen.from);
  const progress = useMyLessonProgress(() => props.game.id);
  const cuePort = useGameCuePort();
  const [stepId, setStepId] = createSignal<string | undefined>(undefined);
  createSteadyEffect(
    () => props.game.id,
    () => setStepId(undefined)
  );
  const useClassroom = () =>
    reachesServer(engine.status()) &&
    (leadsClassroom() || sharedScreen() === SHARED_GAME_SCREEN.classroom);
  const offer = () =>
    facet().easyBot
      ? {
          resume: false as const,
          play: () => {
            props.navigation.requestEasyBot();
            props.navigation.openMode(SHARED_GAME_SCREEN.vsBot, props.game.id);
          },
        }
      : null;
  return { facet, progress, cuePort, stepId, setStepId, useClassroom, offer };
}

function HowToPlayModeScreen(props: SpaceModeRenderProps): JSX.Element {
  const state = useHowToPlayMode(props);
  const Summary = dynamicComponent(() => state.facet().summary);
  return (
    <LessonPlayContext value={state.offer()}>
      <Show
        when={state.useClassroom()}
        fallback={
          <>
            <DefineBackButton
              onPress={() => {
                if (state.stepId() !== undefined) state.setStepId(undefined);
                else props.navigation.backToModes();
              }}
              label={state.stepId() !== undefined ? t`Syllabus` : undefined}
            />
            <GameHowToPlayView
              title={props.game.title}
              summary={<Summary />}
              gameId={props.game.id}
              lesson={state.facet().lesson}
              cues={state.facet().cues}
              gameControl={<GameModeControls />}
              onCue={state.cuePort.play}
              progress={state.progress}
              activeId={state.stepId()}
              onOpen={state.setStepId}
              onDone={props.navigation.backToModes}
              onSyllabus={() => state.setStepId(undefined)}
            />
          </>
        }
      >
        <GameClassroomScreen
          gameId={props.game.id}
          title={props.game.title}
          summary={<Summary />}
          lesson={state.facet().lesson}
          cues={state.facet().cues}
          gameControl={<GameModeControls />}
          onBack={props.navigation.backToModes}
          onBackFromBoard={props.navigation.backFromBoard}
        />
      </Show>
    </LessonPlayContext>
  );
}

function StudyModeScreen(props: SpaceModeRenderProps): JSX.Element {
  const facet = () =>
    present(
      props.game.capabilities?.get(GAME_CAPABILITY.study),
      'study capability'
    );
  const Study = dynamicComponent(() => facet().Component);
  return (
    <>
      <DefineBackButton onPress={props.navigation.backToModes} />
      <Section purpose="setup">
        <GameModeControls />
      </Section>
      <Study onExit={props.navigation.backToModes} />
    </>
  );
}

const MATCHMAKING_MODE: SpaceModeDefinition = {
  ...SPACE_MODE_OUTLINE.matchmaking,
  Status: MatchmakingStatus,
  preload: () => MultiplayerScreen.preload(),
  Render: (props) => (
    <SpaceModeFrame
      game={props.game}
      mode={props.mode}
      navigation={props.navigation}
      besidePlay
    >
      <MultiplayerScreen
        gameId={props.game.id}
        title={props.game.title}
        onBack={props.navigation.backToModes}
        onBackFromBoard={props.navigation.backFromBoard}
      />
    </SpaceModeFrame>
  ),
};

const VS_HUMAN_MODE: SpaceModeDefinition = {
  ...SPACE_MODE_OUTLINE.vsHuman,
  preload: () => preloadPlayScreens(),
  Render: (props) => {
    const openHistory = () =>
      props.navigation.showOwn(SHARED_GAME_SCREEN.historyHome);
    const openStandings = () =>
      props.navigation.showOwn(SHARED_GAME_SCREEN.tournaments);
    return (
      <SpaceModeFrame
        game={props.game}
        mode={props.mode}
        navigation={props.navigation}
        besidePlay
      >
        <PlayFriendScreen
          gameId={props.game.id}
          title={props.game.title}
          onBack={props.navigation.backToModes}
          onBackFromBoard={props.navigation.backFromBoard}
          onHistory={
            props.game.capabilities?.has(GAME_CAPABILITY.history)
              ? openHistory
              : undefined
          }
          onStandings={
            props.game.capabilities?.has(GAME_CAPABILITY.tournaments)
              ? openStandings
              : undefined
          }
        />
      </SpaceModeFrame>
    );
  },
};

const VS_BOT_MODE: SpaceModeDefinition = {
  ...SPACE_MODE_OUTLINE.vsBot,
  preload: () => preloadPlayScreens(),
  Render: (props) => (
    <SpaceModeFrame
      game={props.game}
      mode={props.mode}
      navigation={props.navigation}
      besidePlay
    >
      <PlayBotsModeScreen
        game={props.game}
        mode={props.mode}
        navigation={props.navigation}
      />
    </SpaceModeFrame>
  ),
};

const TOURNAMENTS_MODE: SpaceModeDefinition = {
  ...SPACE_MODE_OUTLINE.tournaments,
  Render: (props) => (
    <SpaceModeFrame
      game={props.game}
      mode={props.mode}
      navigation={props.navigation}
    >
      <GameHistory
        tournaments
        gameId={props.game.id}
        onPlayFriends={() =>
          props.navigation.openMode(SHARED_GAME_SCREEN.vsHuman, props.game.id)
        }
        onBack={props.navigation.backToModes}
      />
    </SpaceModeFrame>
  ),
};

const PUZZLE_PACKS_MODE: SpaceModeDefinition = {
  ...SPACE_MODE_OUTLINE.puzzlePacks,
  preload: () => PuzzlePacksExperience.preload(),
  Render: (props) => {
    const packs = () =>
      present(
        props.game.capabilities?.get(GAME_CAPABILITY.puzzlePacks),
        'puzzle-packs capability'
      );
    return (
      <SpaceModeFrame
        game={props.game}
        mode={props.mode}
        navigation={props.navigation}
      >
        <PuzzlePacksExperience
          gameId={props.game.id}
          title={props.game.title}
          content={packs().content}
          client={packs().client}
          section="play"
          onOpenPacks={() =>
            props.navigation.show(SHARED_GAME_SCREEN.puzzlePacksHome)
          }
          onBack={props.navigation.backToModes}
        />
      </SpaceModeFrame>
    );
  },
};

const PUZZLE_FEED_MODE: SpaceModeDefinition = {
  ...SPACE_MODE_OUTLINE.puzzleFeed,
  preload: () => DeferredPuzzleFeedPlay.preload(),
  Render: (props) => {
    const feed = () =>
      present(
        props.game.capabilities?.get(GAME_CAPABILITY.puzzleFeed),
        'puzzle-feed capability'
      );
    return (
      <SpaceModeFrame
        game={props.game}
        mode={props.mode}
        navigation={props.navigation}
      >
        <PuzzleFrame gameId={props.game.id} puzzleFeed={feed().client}>
          <DeferredPuzzleFeedPlay />
        </PuzzleFrame>
      </SpaceModeFrame>
    );
  },
};

const DAILY_PUZZLE_MODE: SpaceModeDefinition = {
  ...SPACE_MODE_OUTLINE.dailyPuzzle,
  preload: () =>
    Promise.all([
      DeferredDailyPuzzlePlay.preload(),
      PuzzlePacksExperience.preload(),
    ]),
  Render: (props) => {
    const daily = () =>
      present(
        props.game.capabilities?.get(GAME_CAPABILITY.dailyPuzzle),
        'daily-puzzle capability'
      );
    const Daily = dynamicComponent(() => daily().Render);
    return (
      <SpaceModeFrame
        game={props.game}
        mode={props.mode}
        navigation={props.navigation}
      >
        <Daily
          gameId={props.game.id}
          title={props.game.title}
          navigation={props.navigation}
        />
      </SpaceModeFrame>
    );
  },
};

const PUZZLE_SPRINT_MODE: SpaceModeDefinition = {
  ...SPACE_MODE_OUTLINE.puzzleSprint,
  preload: () => DeferredPuzzleChallenge.preload(),
  Render: (props) => {
    const feed = () =>
      present(
        props.game.capabilities?.get(GAME_CAPABILITY.puzzleFeed),
        'puzzle-feed capability'
      );
    return (
      <SpaceModeFrame
        game={props.game}
        mode={props.mode}
        navigation={props.navigation}
      >
        <PuzzleFrame gameId={props.game.id} puzzleFeed={feed().client}>
          <DeferredPuzzleChallenge
            mode="sprint"
            onExit={props.navigation.backToModes}
          />
        </PuzzleFrame>
      </SpaceModeFrame>
    );
  },
};

const PUZZLE_SURVIVAL_MODE: SpaceModeDefinition = {
  ...SPACE_MODE_OUTLINE.puzzleSurvival,
  preload: () => DeferredPuzzleChallenge.preload(),
  Render: (props) => {
    const feed = () =>
      present(
        props.game.capabilities?.get(GAME_CAPABILITY.puzzleFeed),
        'puzzle-feed capability'
      );
    return (
      <SpaceModeFrame
        game={props.game}
        mode={props.mode}
        navigation={props.navigation}
      >
        <PuzzleFrame gameId={props.game.id} puzzleFeed={feed().client}>
          <DeferredPuzzleChallenge
            mode="survival"
            onExit={props.navigation.backToModes}
          />
        </PuzzleFrame>
      </SpaceModeFrame>
    );
  },
};

const PUZZLE_BUILD_MODE: SpaceModeDefinition = {
  ...SPACE_MODE_OUTLINE.puzzleBuild,
  preload: () => PuzzlePacksExperience.preload(),
  Render: (props) => {
    const packs = () =>
      present(
        props.game.capabilities?.get(GAME_CAPABILITY.puzzleBuild),
        'puzzle-build capability'
      );
    return (
      <SpaceModeFrame
        game={props.game}
        mode={props.mode}
        navigation={props.navigation}
      >
        <PuzzlePacksExperience
          gameId={props.game.id}
          title={props.game.title}
          content={packs().content}
          client={packs().client}
          section="build"
          onOpenPacks={() =>
            props.navigation.openMode(
              SHARED_GAME_SCREEN.puzzlePacksHome,
              props.game.id
            )
          }
          onBack={props.navigation.backToModes}
        />
      </SpaceModeFrame>
    );
  },
};

const CLASSROOM_MODE: SpaceModeDefinition = {
  ...SPACE_MODE_OUTLINE.classroom,
  Render: (props) => (
    <SpaceModeFrame
      game={props.game}
      mode={props.mode}
      navigation={props.navigation}
    >
      <HowToPlayModeScreen
        game={props.game}
        mode={props.mode}
        navigation={props.navigation}
      />
    </SpaceModeFrame>
  ),
};

const STUDY_MODE: SpaceModeDefinition = {
  ...SPACE_MODE_OUTLINE.study,
  Render: (props) => (
    <SpaceModeFrame
      game={props.game}
      mode={props.mode}
      navigation={props.navigation}
    >
      <StudyModeScreen
        game={props.game}
        mode={props.mode}
        navigation={props.navigation}
      />
    </SpaceModeFrame>
  ),
};

const HISTORY_MODE: SpaceModeDefinition = {
  ...SPACE_MODE_OUTLINE.history,
  Render: (props) => {
    const history = () =>
      present(
        props.game.capabilities?.get(GAME_CAPABILITY.history),
        'history capability'
      );
    const History = dynamicComponent(() => history().Render);
    return (
      <SpaceModeFrame
        game={props.game}
        mode={props.mode}
        navigation={props.navigation}
      >
        <History
          gameId={props.game.id}
          title={props.game.title}
          navigation={props.navigation}
        />
      </SpaceModeFrame>
    );
  },
};

const SETTINGS_MODE: SpaceModeDefinition = {
  ...SPACE_MODE_OUTLINE.settings,
  preload: () => GameSettingsScreen.preload(),
  Render: (props) => {
    const settings = () =>
      present(
        props.game.capabilities?.get(GAME_CAPABILITY.settings),
        'settings capability'
      );
    return (
      <SpaceModeFrame
        game={props.game}
        mode={props.mode}
        navigation={props.navigation}
      >
        <GameSettingsScreen
          gameId={props.game.id}
          settings={settings().settings}
          onBack={props.navigation.backToModes}
        />
      </SpaceModeFrame>
    );
  },
};

export const SPACE_MODE_DEFINITIONS: readonly SpaceModeDefinition[] = [
  MATCHMAKING_MODE,
  VS_HUMAN_MODE,
  VS_BOT_MODE,
  TOURNAMENTS_MODE,
  PUZZLE_PACKS_MODE,
  PUZZLE_FEED_MODE,
  DAILY_PUZZLE_MODE,
  PUZZLE_SPRINT_MODE,
  PUZZLE_SURVIVAL_MODE,
  PUZZLE_BUILD_MODE,
  CLASSROOM_MODE,
  STUDY_MODE,
  HISTORY_MODE,
  SETTINGS_MODE,
];

export const SPACE_MODE_REGISTRY = createSpaceModeRegistry(
  SPACE_MODE_DEFINITIONS
);
