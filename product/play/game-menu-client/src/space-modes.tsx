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

function KeyedSpaceModeFrame(
  props: SpaceModeRenderProps & {
    readonly besidePlay?: boolean | undefined;
    readonly render: (game: SpaceModeRenderProps['game']) => JSX.Element;
  }
): JSX.Element {
  return (
    <SpaceModeFrame
      game={props.game}
      mode={props.mode}
      navigation={props.navigation}
      besidePlay={props.besidePlay}
    >
      <Show when={props.game} keyed>
        {(game) => props.render(game)}
      </Show>
    </SpaceModeFrame>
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
  Render: (props) => (
    <KeyedSpaceModeFrame
      game={props.game}
      mode={props.mode}
      navigation={props.navigation}
      besidePlay
      render={(game) => (
        <PlayFriendScreen
          gameId={game.id}
          title={game.title}
          onBack={props.navigation.backToModes}
          onBackFromBoard={props.navigation.backFromBoard}
          onHistory={
            game.capabilities?.has(GAME_CAPABILITY.history)
              ? () => props.navigation.showOwn(SHARED_GAME_SCREEN.historyHome)
              : undefined
          }
          onStandings={
            game.capabilities?.has(GAME_CAPABILITY.tournaments)
              ? () => props.navigation.showOwn(SHARED_GAME_SCREEN.tournaments)
              : undefined
          }
        />
      )}
    />
  ),
};

const VS_BOT_MODE: SpaceModeDefinition = {
  ...SPACE_MODE_OUTLINE.vsBot,
  preload: () => preloadPlayScreens(),
  Render: (props) => (
    <KeyedSpaceModeFrame
      game={props.game}
      mode={props.mode}
      navigation={props.navigation}
      besidePlay
      render={(game) => (
        <PlayBotsModeScreen
          game={game}
          mode={props.mode}
          navigation={props.navigation}
        />
      )}
    />
  ),
};

const TOURNAMENTS_MODE: SpaceModeDefinition = {
  ...SPACE_MODE_OUTLINE.tournaments,
  Render: (props) => (
    <KeyedSpaceModeFrame
      game={props.game}
      mode={props.mode}
      navigation={props.navigation}
      render={(game) => (
        <GameHistory
          tournaments
          gameId={game.id}
          onPlayFriends={() =>
            props.navigation.openMode(SHARED_GAME_SCREEN.vsHuman, game.id)
          }
          onBack={props.navigation.backToModes}
        />
      )}
    />
  ),
};

const PUZZLE_PACKS_MODE: SpaceModeDefinition = {
  ...SPACE_MODE_OUTLINE.puzzlePacks,
  preload: () => PuzzlePacksExperience.preload(),
  Render: (props) => (
    <KeyedSpaceModeFrame
      game={props.game}
      mode={props.mode}
      navigation={props.navigation}
      render={(game) => {
        const packs = present(
          game.capabilities?.get(GAME_CAPABILITY.puzzlePacks),
          'puzzle-packs capability'
        );
        return (
          <PuzzlePacksExperience
            gameId={game.id}
            title={game.title}
            content={packs.content}
            client={packs.client}
            section="play"
            onOpenPacks={() =>
              props.navigation.show(SHARED_GAME_SCREEN.puzzlePacksHome)
            }
            onBack={props.navigation.backToModes}
          />
        );
      }}
    />
  ),
};

const PUZZLE_FEED_MODE: SpaceModeDefinition = {
  ...SPACE_MODE_OUTLINE.puzzleFeed,
  preload: () => DeferredPuzzleFeedPlay.preload(),
  Render: (props) => (
    <KeyedSpaceModeFrame
      game={props.game}
      mode={props.mode}
      navigation={props.navigation}
      render={(game) => {
        const feed = present(
          game.capabilities?.get(GAME_CAPABILITY.puzzleFeed),
          'puzzle-feed capability'
        );
        return (
          <PuzzleFrame gameId={game.id} puzzleFeed={feed.client}>
            <DeferredPuzzleFeedPlay />
          </PuzzleFrame>
        );
      }}
    />
  ),
};

const DAILY_PUZZLE_MODE: SpaceModeDefinition = {
  ...SPACE_MODE_OUTLINE.dailyPuzzle,
  preload: () =>
    Promise.all([
      DeferredDailyPuzzlePlay.preload(),
      PuzzlePacksExperience.preload(),
    ]),
  Render: (props) => (
    <KeyedSpaceModeFrame
      game={props.game}
      mode={props.mode}
      navigation={props.navigation}
      render={(game) => {
        const Daily = present(
          game.capabilities?.get(GAME_CAPABILITY.dailyPuzzle),
          'daily-puzzle capability'
        ).Render;
        return (
          <Daily
            gameId={game.id}
            title={game.title}
            navigation={props.navigation}
          />
        );
      }}
    />
  ),
};

function puzzleChallengeMode(
  outline: (typeof SPACE_MODE_OUTLINE)['puzzleSprint' | 'puzzleSurvival'],
  mode: 'sprint' | 'survival'
): SpaceModeDefinition {
  return {
    ...outline,
    preload: () => DeferredPuzzleChallenge.preload(),
    Render: (props) => (
      <KeyedSpaceModeFrame
        game={props.game}
        mode={props.mode}
        navigation={props.navigation}
        render={(game) => {
          const feed = present(
            game.capabilities?.get(GAME_CAPABILITY.puzzleFeed),
            'puzzle-feed capability'
          );
          return (
            <PuzzleFrame gameId={game.id} puzzleFeed={feed.client}>
              <DeferredPuzzleChallenge
                mode={mode}
                onExit={props.navigation.backToModes}
              />
            </PuzzleFrame>
          );
        }}
      />
    ),
  };
}

const PUZZLE_SPRINT_MODE = puzzleChallengeMode(
  SPACE_MODE_OUTLINE.puzzleSprint,
  'sprint'
);

const PUZZLE_SURVIVAL_MODE = puzzleChallengeMode(
  SPACE_MODE_OUTLINE.puzzleSurvival,
  'survival'
);

const PUZZLE_BUILD_MODE: SpaceModeDefinition = {
  ...SPACE_MODE_OUTLINE.puzzleBuild,
  preload: () => PuzzlePacksExperience.preload(),
  Render: (props) => (
    <KeyedSpaceModeFrame
      game={props.game}
      mode={props.mode}
      navigation={props.navigation}
      render={(game) => {
        const packs = present(
          game.capabilities?.get(GAME_CAPABILITY.puzzleBuild),
          'puzzle-build capability'
        );
        return (
          <PuzzlePacksExperience
            gameId={game.id}
            title={game.title}
            content={packs.content}
            client={packs.client}
            section="build"
            onOpenPacks={() =>
              props.navigation.openMode(
                SHARED_GAME_SCREEN.puzzlePacksHome,
                game.id
              )
            }
            onBack={props.navigation.backToModes}
          />
        );
      }}
    />
  ),
};

const CLASSROOM_MODE: SpaceModeDefinition = {
  ...SPACE_MODE_OUTLINE.classroom,
  Render: (props) => (
    <KeyedSpaceModeFrame
      game={props.game}
      mode={props.mode}
      navigation={props.navigation}
      render={(game) => (
        <HowToPlayModeScreen
          game={game}
          mode={props.mode}
          navigation={props.navigation}
        />
      )}
    />
  ),
};

const STUDY_MODE: SpaceModeDefinition = {
  ...SPACE_MODE_OUTLINE.study,
  Render: (props) => (
    <KeyedSpaceModeFrame
      game={props.game}
      mode={props.mode}
      navigation={props.navigation}
      render={(game) => (
        <StudyModeScreen
          game={game}
          mode={props.mode}
          navigation={props.navigation}
        />
      )}
    />
  ),
};

const HISTORY_MODE: SpaceModeDefinition = {
  ...SPACE_MODE_OUTLINE.history,
  Render: (props) => (
    <KeyedSpaceModeFrame
      game={props.game}
      mode={props.mode}
      navigation={props.navigation}
      render={(game) => {
        const History = present(
          game.capabilities?.get(GAME_CAPABILITY.history),
          'history capability'
        ).Render;
        return (
          <History
            gameId={game.id}
            title={game.title}
            navigation={props.navigation}
          />
        );
      }}
    />
  ),
};

const SETTINGS_MODE: SpaceModeDefinition = {
  ...SPACE_MODE_OUTLINE.settings,
  preload: () => GameSettingsScreen.preload(),
  Render: (props) => (
    <KeyedSpaceModeFrame
      game={props.game}
      mode={props.mode}
      navigation={props.navigation}
      render={(game) => {
        const settings = present(
          game.capabilities?.get(GAME_CAPABILITY.settings),
          'settings capability'
        );
        return (
          <GameSettingsScreen
            gameId={game.id}
            settings={settings.settings}
            onBack={props.navigation.backToModes}
          />
        );
      }}
    />
  ),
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
