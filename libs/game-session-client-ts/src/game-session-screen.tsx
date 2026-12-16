import {
  gameSessionPersonSide,
  type PlayMode,
} from '@libs/game-session-shared-ts/game-session-state';
import { DecisionGate } from '@libs/permissions-client-ts/decision-gate';
import { UserProfileAvatar } from '@libs/profile-client-ts/user-profile-avatar';
import { UserUsername } from '@libs/profile-client-ts/user-username';
import { useGameLaunch } from '@libs/spaces-client-ts/game-setup-mode';
import { usePlayNavigation } from '@libs/spaces-client-ts/game-stage-back';
import { ModeScreens } from '@libs/spaces-client-ts/mode-screens';
import { useSpaceRoomSessionId } from '@libs/spaces-client-ts/space-room-context';
import { useSpaceScreenChrome } from '@libs/spaces-client-ts/space-screen-chrome';
import {
  DefineBackButton,
  useGameChoicesName,
} from '@libs/spaces-client-ts/spaces-nav-context';
import { useModeVisit } from '@libs/spaces-client-ts/use-mode-visit';
import type { CompanionFacts } from '@pkgs/game-companion-shared-ts/companion-session';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { useGamePresentation } from '@pkgs/turn-game-client-ts/turn-games-context';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
import { Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  dynamicComponent,
  Show,
  untrack,
} from 'solid-js';
import {
  FrameBoardMount,
  useBoardLineStatus,
  useFrameBoard,
} from './game-frame-play';
import { useFrameResult } from './game-frame-result';
import { createFrameConfirm, FrameConfirmDialog } from './game-frame-shell';
import type { FrameConnection, FramePeople } from './game-frame-view-types';
import { useFrameWatcherCount } from './game-frame-watchers';
import { useRefusalText } from './game-session-error';
import { useOtherGame } from './game-session-other-game';
import { GameSessionSetupBoard } from './game-session-private-setup';
import { frameConnection, useFrameStatus } from './game-session-status';
import { GameSessionTest } from './game-session-test';
import { PlayBotsScreenView } from './play-bots-screen-view';
import { PlayFriendScreenView } from './play-friend-screen-view';
import { sessionCompanionFacts } from './session-companion-facts';
import { framePlays, SessionDenial } from './session-screen-view';
import { createLossAfterFirstConnection } from './settled-connection-loss';
import {
  useFrameBoardState,
  useFrameNext,
  useFramePlay,
  useFrameRecord,
} from './use-frame-play';
import { useFrameReview } from './use-frame-review';
import { useFrameOpponents, useFrameTable } from './use-frame-seats';
import { useFrameSetup } from './use-frame-setup';
import { useGameSessionReview } from './use-game-session-review';
import type { GameSessionScreenModel } from './use-game-session-screen';
import {
  followsSessionResult,
  useGameSessionScreen,
} from './use-game-session-screen';
import { useLiveCompanion } from './use-live-companion';
import { useSessionCues } from './use-session-cues';

const views = {
  'vs-human': PlayFriendScreenView,
  'vs-bot': PlayBotsScreenView,
};

const PEOPLE: FramePeople = {
  name: (person, player) => (
    <UserUsername
      profileId={person}
      withAt={false}
      purpose={player ? 'player' : 'account'}
    />
  ),
  avatar: (person, purpose) => (
    <UserProfileAvatar profileId={person} purpose={purpose} />
  ),
};

type FrameProps = {
  model: GameSessionScreenModel;
  title: JSX.Element;
  onBackFromBoard: (personal: boolean) => void;
  mode: PlayMode;
};

function useFramePresentationFacts(model: FrameProps['model']) {
  const presentation = useGamePresentation();
  const shown = () => {
    const game = model.current();
    return presentation(game?.fen ?? model.initialPosition());
  };
  return {
    name: (): string | undefined => shown()?.name(),
    goal: (): string | undefined => shown()?.goal?.(),
    ruleReminder: (): string | undefined => shown()?.ruleReminder?.(),
    playfield: () => shown()?.frame.playfield,
    directBoard: () => shown()?.directBoard,
    canFlip: () => shown()?.canFlip,
  };
}

function useCompanionFacts(model: FrameProps['model']) {
  const presentation = useGamePresentation();
  return createMemo((): CompanionFacts | null => {
    const game = model.current();
    if (game === null) return null;
    return sessionCompanionFacts(
      game,
      model.mySide(),
      presentation(game.fen).id
    );
  });
}

function useStageStatus(
  model: GameSessionScreenModel,
  board: ReturnType<typeof useFrameBoard>
) {
  return useBoardLineStatus(
    useFrameStatus(model),
    board,
    () => model.current()?.status === 'active'
  );
}

export function useLeavePlay(
  model: Pick<GameSessionScreenModel, 'current' | 'resignCurrent' | 'myId'>,
  canResign: () => boolean,
  backFromBoard: FrameProps['onBackFromBoard'],
  options?: { setupBack: () => void; draw: () => boolean }
) {
  return usePlayNavigation(
    () => {
      const game = model.current();
      if (!game || !framePlays(game.status)) return { phase: 'setup' };
      const watching = {
        phase: 'watching',
        leave: () => backFromBoard(true),
      } as const;
      if (followsSessionResult(game, model.myId())) return watching;
      if (game.status !== 'active') return { phase: 'finished', id: game.id };
      if (canResign())
        return {
          phase: 'playing',
          id: game.id,
          action: 'resign',
          draw: options?.draw() ?? false,
          submit: () => model.resignCurrent(game.id),
        };
      return gameSessionPersonSide(game, model.myId()) === null
        ? watching
        : { phase: 'locked' };
    },
    { menu: () => backFromBoard(false), setupBack: options?.setupBack }
  );
}

function useShownConnection(model: GameSessionScreenModel) {
  const lost = createLossAfterFirstConnection(
    () => frameConnection(model) !== 'online'
  );
  return (): FrameConnection => (lost() ? frameConnection(model) : 'online');
}

function useHeardTable(model: GameSessionScreenModel) {
  const watchers = useFrameWatcherCount(model.current);
  return { watchers, ...useSessionCues(model, watchers) };
}

function useBoardTip(
  model: GameSessionScreenModel,
  review: ReturnType<typeof useGameSessionReview>,
  heard: ReturnType<typeof useHeardTable>
) {
  const presentation = useGamePresentation();
  return createMemo(() => {
    const current = model.current();
    const side = model.mySide();
    if (!current || !side) return null;
    const playing = current.status === 'active';
    if (playing && current.mode !== 'vs-bot') return null;
    const position = review.reviewing() ? review.fen() : heard.position();
    if (!position) return null;
    return presentation(position).companionTip?.(position, side) ?? null;
  });
}

function useFrameCompanion(
  model: GameSessionScreenModel,
  review: ReturnType<typeof useGameSessionReview>,
  heard: ReturnType<typeof useHeardTable>
) {
  return {
    boardTip: useBoardTip(model, review, heard),
    companionFacts: useCompanionFacts(model),
  };
}

function useFrameNavigation(
  props: FrameProps,
  play: ReturnType<typeof useFramePlay>
) {
  const model = props.model;
  return useLeavePlay(
    model,
    () => play().canResign || play().heldResign,
    props.onBackFromBoard,
    {
      setupBack: () => {
        void model.leaveSetup();
        model.back();
      },
      draw: () => model.sides().length > 2,
    }
  );
}

function useFrameState(props: FrameProps) {
  const model = props.model;
  const review = useGameSessionReview(model);
  const heard = useHeardTable(model);
  const live = useLiveCompanion(model);
  const reviewed = useFrameReview(model, review);
  const board = useFrameBoard(
    model,
    review,
    heard.arrival,
    () =>
      (review.live() ? live.pointed() : null) ??
      reviewed.pointed(review.displayedPly())
  );
  const refusal = useRefusalText();
  const status = useStageStatus(model, board);
  const setup = useFrameSetup(model);
  const opponents = useFrameOpponents(model);
  const table = useFrameTable(model, board);
  const play = useFramePlay(model, board);
  const result = useFrameResult(model);
  const next = useFrameNext(model);
  const record = useFrameRecord(model, review);
  const boardState = useFrameBoardState(model, review, board);
  const shown = useFramePresentationFacts(model);
  const other = useOtherGame(model, shown.name);
  const Screen = dynamicComponent(
    () => views[model.current()?.mode ?? props.mode]
  );
  const leave = useFrameNavigation(props, play);
  const connection = useShownConnection(model);
  return {
    model,
    review,
    heard,
    live,
    ...useFrameCompanion(model, review, heard),
    reviewed,
    board,
    refusal,
    status,
    setup,
    opponents,
    table,
    play,
    result,
    next,
    record,
    boardState,
    shown,
    other,
    Screen,
    leave,
    confirm: createFrameConfirm(),
    connection,
  };
}

type FrameState = ReturnType<typeof useFrameState>;

type FrameScreenViewProps = {
  readonly frame: FrameState;
  readonly title: JSX.Element;
};

function shuffleSetup(model: GameSessionScreenModel): Promise<void> {
  if (model.current() === null) model.privateSetup.preview()?.random();
  else model.privateSetup.random();
  return Promise.resolve();
}

function FrameScreenView(props: FrameScreenViewProps): JSX.Element {
  const chrome = useSpaceScreenChrome();
  const frame = props.frame;
  const model = frame.model;
  return (
    <frame.Screen
      title={frame.shown.name() ?? props.title}
      goal={frame.shown.goal()}
      ruleReminder={frame.shown.ruleReminder()}
      otherGame={frame.other.notice()}
      phase={model.current()?.status ?? 'none'}
      confirm={frame.confirm}
      viewerSide={model.mySide()}
      watchers={frame.heard.watchers()}
      connection={frame.connection()}
      error={frame.refusal(model.error(), model.current()?.fen)}
      stopped={model.simulation.error()}
      onReopen={() => model.simulation.restart()}
      status={frame.status()}
      canCreate={model.canCreate()}
      quickStart={model.quickStart()}
      previewComplete={model.privateSetup.preview()?.complete()}
      onShare={chrome.onShare}
      entry={model.entry()}
      sides={model.sides()}
      opponents={frame.opponents()}
      setup={frame.setup()}
      table={frame.table()}
      play={frame.play()}
      result={frame.leave.exiting() ? null : frame.result()}
      next={frame.next()}
      record={frame.record()}
      companion={frame.live.companion()}
      boardTip={frame.boardTip()}
      companionFacts={frame.companionFacts()}
      gameKey={model.current()?.id}
      companionReview={frame.reviewed.review()}
      board={<FrameBoardMount board={frame.board} />}
      setupBoard={<GameSessionSetupBoard model={model} />}
      boardState={frame.boardState()}
      playfield={frame.shown.playfield()}
      directBoard={frame.shown.directBoard()}
      canFlip={frame.shown.canFlip()}
      people={PEOPLE}
      onChoose={model.choose}
      onReady={model.ready}
      onStartTable={model.startTable()}
      onStartBots={model.startBots}
      onChallenge={model.challenge}
      onRandomSetup={() => shuffleSetup(model)}
      onBack={frame.leave.back}
      onSeek={frame.reviewed.seek}
      onReturnLive={frame.review.returnLive}
      onReviewing={frame.review.setReviewing}
      onSelectRecord={frame.review.select}
      onOpenHistory={() => model.openHistory?.()}
    />
  );
}

type MenuStartModel = Omit<
  Pick<
    GameSessionScreenModel,
    | 'current'
    | 'elsewhere'
    | 'canCreate'
    | 'quickStart'
    | 'connected'
    | 'entry'
    | 'startBots'
    | 'challenge'
    | 'openTable'
  >,
  'current' | 'elsewhere' | 'entry'
> & {
  readonly current: Accessor<ReturnType<GameSessionScreenModel['current']>>;
  readonly elsewhere: Accessor<ReturnType<GameSessionScreenModel['elsewhere']>>;
  readonly entry: Accessor<ReturnType<GameSessionScreenModel['entry']>>;
};

function canStartMenuSession(args: {
  readonly requested: boolean;
  readonly readOnly: boolean;
  readonly model: MenuStartModel;
}): boolean {
  const { requested, readOnly, model } = args;
  if (!requested || readOnly) return false;
  return model.current() === null && model.elsewhere() === null;
}

function resolveHumanStartAction(
  model: MenuStartModel,
  online: boolean,
  launch: ReturnType<typeof useGameLaunch>
): 'wait' | 'skip' | 'start' {
  if (!online) return 'skip';
  if (!model.connected()) return 'wait';
  const launchAllowed = launch !== 'local' || model.entry().local;
  return model.canCreate() && launchAllowed ? 'start' : 'skip';
}

function resolveMenuStartAction(args: {
  readonly requested: boolean;
  readonly readOnly: boolean;
  readonly online: boolean;
  readonly model: MenuStartModel;
  readonly mode: PlayMode;
  readonly launch: ReturnType<typeof useGameLaunch>;
}): 'wait' | 'skip' | 'start' {
  const { requested, readOnly, online, model, mode, launch } = args;
  if (!canStartMenuSession({ requested, readOnly, model })) return 'skip';
  if (mode === 'vs-bot')
    return model.quickStart() && model.canCreate() ? 'start' : 'skip';
  return resolveHumanStartAction(model, online, launch);
}

function runMenuStartOperation(
  model: MenuStartModel,
  mode: PlayMode,
  launch: ReturnType<typeof useGameLaunch>
): Promise<unknown> {
  if (mode === 'vs-bot') return model.startBots();
  if (launch === 'local') {
    return model.challenge(undefined, {
      local: true,
      minutes: 0,
      increment: 0,
    });
  }
  return model.openTable();
}

export function useMenuStart(props: {
  readonly model: MenuStartModel;
  readonly mode: PlayMode;
}) {
  const model = props.model;
  const device = useSpaceSessionStatus();
  const sync = useSyncEngine();
  const mode = untrack(() => props.mode);
  const launch = useGameLaunch(mode);
  let requested = launch !== undefined;
  const [opening, setOpening] = createSignal(requested);
  createEffect(
    () =>
      resolveMenuStartAction({
        requested,
        readOnly: device?.readOnly === true,
        online: sync.status().online,
        model,
        mode,
        launch,
      }),
    (action) => {
      if (action === 'wait' || !requested) return;
      requested = false;
      if (action !== 'start') {
        setOpening(false);
        return;
      }
      const operation = untrack(() =>
        runMenuStartOperation(model, mode, launch)
      );
      void operation.catch(() => undefined).finally(() => setOpening(false));
    }
  );
  return opening;
}

function GameSessionFrame(props: FrameProps): JSX.Element {
  const frame = useFrameState(props);
  const opening = useMenuStart(props);
  const visit = useModeVisit();
  createEffect(
    () => !opening() && !framePlays(frame.model.current()?.status ?? 'none'),
    (setup) => {
      if (setup) visit.showSetup();
    }
  );
  const screen = () => <FrameScreenView frame={frame} title={props.title} />;
  return (
    <>
      {frame.other.title()}
      <ModeScreens
        navigation={frame.leave}
        setup={() => (
          <Show when={!opening()} fallback={<Loading scope="page" />}>
            {screen()}
          </Show>
        )}
        play={screen}
      />
      <FrameConfirmDialog
        confirm={frame.confirm}
        onChoose={frame.model.choose}
        beforeGame={frame.model.current()?.status === 'configuring'}
        drawnByResigning={frame.model.sides().length > 2}
      />
      <GameSessionTest model={frame.model} review={frame.review} />
    </>
  );
}

export type PlayScreenProps = {
  gameId: string;
  onBack: () => void;
  title?: string | undefined;
  onHistory?: (() => void) | undefined;
  onBackFromBoard: (personal: boolean) => void;
};

type WiredPlay = {
  readonly mode: PlayMode;
  readonly fallbackTitle: JSX.Element;
};

export function WiredPlayScreen(
  props: PlayScreenProps & WiredPlay
): JSX.Element {
  const spaceId = useSpaceRoomSessionId();
  return (
    <Show when={spaceId()} keyed>
      {(_room) => (
        <RoomPlayScreen
          gameId={props.gameId}
          onBack={props.onBack}
          title={props.title}
          onHistory={props.onHistory}
          onBackFromBoard={props.onBackFromBoard}
          mode={props.mode}
          fallbackTitle={props.fallbackTitle}
        />
      )}
    </Show>
  );
}

function RoomPlayScreen(props: PlayScreenProps & WiredPlay): JSX.Element {
  const model = useGameSessionScreen(
    props.mode,
    props.onBack,
    () => props.gameId,
    props.onHistory
  );
  const title = (): JSX.Element => props.title ?? props.fallbackTitle;
  const choices = useGameChoicesName();
  return (
    <>
      <DecisionGate
        decision={model.watchDecision()}
        testId="game-session-denial"
        denied={(denial) => (
          <>
            <DefineBackButton onPress={model.back} label={choices()} />
            <SessionDenial mode={props.mode} title={title()} denial={denial} />
          </>
        )}
      >
        <GameSessionFrame
          model={model}
          title={title()}
          onBackFromBoard={props.onBackFromBoard}
          mode={props.mode}
        />
      </DecisionGate>
    </>
  );
}
