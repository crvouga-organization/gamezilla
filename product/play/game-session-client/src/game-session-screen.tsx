import { HintMarks } from '@product/game-companion-client/guidance';
import type { CompanionFacts } from '@product/game-companion-shared/companion-session';
import {
  gameSessionAwaitingSetup,
  gameSessionSetupReadySides,
  gameSessionSharesBoard,
  type PlayMode,
} from '@product/game-session-shared/game-session-state';
import { DecisionGate } from '@product/permissions-client/decision-gate';
import { UserProfileAvatar } from '@product/profile-client/user-profile-avatar';
import { UserUsername } from '@product/profile-client/user-username';
import { ModeScreens } from '@product/spaces-client/mode-screens';
import { useSpaceRoomSessionId } from '@product/spaces-client/space-room-context';
import { useSpaceScreenChrome } from '@product/spaces-client/space-screen-chrome';
import {
  DefineBackButton,
  useGameChoicesName,
} from '@product/spaces-client/spaces-nav-context';
import { useGamePresentation } from '@product/turn-game-client/turn-games-context';
import type { JSX } from '@solidjs/web';
import {
  createEffect,
  createMemo,
  dynamicComponent,
  merge,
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
import type {
  FrameConnection,
  FramePeople,
  FramePhase,
  FramePlaySetup,
} from './game-frame-view-types';
import { useFrameWatcherCount } from './game-frame-watchers';
import { useRefusalText } from './game-session-error';
import { useOtherGame } from './game-session-other-game';
import { GameSessionSetupBoard } from './game-session-private-setup';
import { frameConnection, useFrameStatus } from './game-session-status';
import { GameSessionTest } from './game-session-test';
import { useHostClosedNotice } from './host-closed-notice';
import { PlayBotsScreenView } from './play-bots-screen-view';
import { PlayFriendScreenView } from './play-friend-screen-view';
import { sessionCompanionFacts } from './session-companion-facts';
import { framePlays, SessionDenial } from './session-screen-view';
import { createLossAfterFirstConnection } from './settled-connection-loss';
import { canCancelSetup, useSetupReturn } from './setup-return';
import { useBotDraft } from './use-bot-draft';
import { useBotSettingsMemory } from './use-bot-settings-memory';
import { useFirstGameLesson } from './use-first-game';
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
import { useGameSessionScreen } from './use-game-session-screen';
import { useLeavePlay } from './use-leave-play';
import { useLiveCompanion } from './use-live-companion';
import { useQuickBotStart } from './use-quick-bot-start';
import { useSessionCues } from './use-session-cues';

export { useLeavePlay } from './use-leave-play';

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
  gameId: () => string;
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
  return useBoardLineStatus(useFrameStatus(model), board, () => {
    const game = model.current();
    return game?.status === 'active' && !gameSessionAwaitingSetup(game);
  });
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
    if (!current || !side || gameSessionAwaitingSetup(current)) return null;
    const playing = current.status === 'active';
    if (playing && current.mode !== 'vs-bot') return null;
    const position = review.reviewing() ? review.fen() : heard.position();
    if (!position) return null;
    const hand = position === current.fen ? model.ownHand() : null;
    return presentation(position).companionTip?.(position, side, hand) ?? null;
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
  play: ReturnType<typeof useFramePlay>,
  setupBack: () => void
) {
  const model = props.model;
  const leave = useLeavePlay(
    model,
    () => play().canResign || play().heldResign,
    props.onBackFromBoard,
    {
      setupBack,
      draw: () => model.sides().length > 2,
      canCancel: () => play().canCancel,
      close: model.putAway,
    }
  );
  return {
    ...leave,
    back: () => {
      const game = model.current();
      if (
        props.mode === 'vs-bot' &&
        game?.mode === 'vs-bot' &&
        model.aftermath.rematch()?.total === 1
      ) {
        model.putAway(game.id);
        props.onBackFromBoard(false);
        return;
      }
      leave.back();
    },
  };
}

function useBoardConfirm(model: GameSessionScreenModel) {
  const confirm = createFrameConfirm();
  createEffect(
    () =>
      model.current()?.mode === 'vs-bot' &&
      model.aftermath.rematch()?.total === 1,
    (finishedSolo) => {
      if (finishedSolo && untrack(confirm.asked)?.operation === 'resign')
        confirm.close();
    }
  );
  createEffect(
    () => {
      const game = model.current();
      return [game?.id, game?.revision, game?.status] as const;
    },
    (key, previous) => {
      if (
        previous &&
        key.some((v, i) => v !== previous[i]) &&
        untrack(confirm.asked)?.operation === 'takeback'
      )
        confirm.close();
    }
  );
  return confirm;
}

function useFramePlaySetup(model: GameSessionScreenModel) {
  return createMemo((): FramePlaySetup | null => {
    const game = model.current();
    if (game === null || !gameSessionAwaitingSetup(game)) return null;
    const side = model.mySide();
    const ready =
      side !== null && gameSessionSetupReadySides(game).includes(side);
    return {
      showBoard: side !== null,
      choosing: model.privateSetup.choosing(),
      complete: model.privateSetup.complete(),
      ready,
      allReady: game.sides.every((s) =>
        gameSessionSetupReadySides(game).includes(s)
      ),
      locked: ready || !model.connected(),
      manyPlayers: game.sides.length > 2,
    };
  });
}

function useFrameExit(props: FrameProps) {
  const source = props.model;
  const tellHostClosed = useHostClosedNotice({
    game: source.current,
    me: source.myId,
  });
  const exit = useSetupReturn({
    phase: () => source.current()?.status ?? 'none',
    id: () => source.current()?.id,
    snapshot: source.current,
    started: () => source.current()?.startedAt != null,
    choose: source.choose,
    menu(id, origin) {
      if (origin === 'remote') {
        tellHostClosed();
        props.onBackFromBoard(false);
      } else source.back();
      if (id !== undefined) source.dismiss(id);
    },
  });
  const setupBack = (expired: boolean) => {
    const game = source.current();
    if (!game) return source.back();
    if (game.status !== 'configuring') return;
    if (!canCancelSetup(source.canCancel(), expired, source.canCreate()))
      return props.onBackFromBoard(true);
    void exit.cancel(game.id).catch(() => undefined);
  };
  const model = {
    ...source,
    current: createMemo(() => exit.held()?.value ?? source.current()),
  };
  return { ...exit, model, setupBack };
}

function useFrameState(props: FrameProps) {
  const exit = useFrameExit(props);
  const model = exit.model;
  const review = useGameSessionReview(model);
  const heard = useHeardTable(model);
  const live = useLiveCompanion(model, review.currentMoves);
  const reviewed = useFrameReview(model, review);
  const board = useFrameBoard(model, review, heard.arrival, () =>
    review.live() ? live.pointed() : reviewed.pointed(review.boardPly())
  );
  const memory = useBotSettingsMemory(model.myId, props.gameId);
  const draft = useBotDraft(model, props.mode, memory.remember);
  const setup = useFrameSetup(draft.model);
  const table = useFrameTable(model, board);
  const play = useFramePlay(model, board, review.live);
  const result = useFrameResult(model);
  const record = useFrameRecord(model, review);
  const boardState = useFrameBoardState(model, review, board);
  const shown = useFramePresentationFacts(model);
  const other = useOtherGame(model, shown.name);
  const Screen = dynamicComponent(
    () => views[model.current()?.mode ?? props.mode]
  );
  return {
    model,
    review,
    heard,
    live,
    ...useFrameCompanion(model, review, heard),
    draft,
    reviewed,
    board,
    refusal: useRefusalText(),
    status: useStageStatus(model, board),
    setup,
    opponents: useFrameOpponents(model),
    table,
    play,
    playSetup: useFramePlaySetup(model),
    result,
    next: useFrameNext(model),
    record,
    boardState,
    shown,
    other,
    Screen,
    leave: useFrameNavigation(merge(props, { model }), play, () =>
      exit.setupBack(setup()?.start.reason?.kind === 'arena-expired')
    ),
    confirm: useBoardConfirm(model),
    connection: useShownConnection(model),
    chrome: useSpaceScreenChrome(),
    opening: useQuickBotStart(model, props.mode, memory).opening,
    firstGameLesson: useFirstGameLesson(model),
  };
}

type FrameState = ReturnType<typeof useFrameState>;

type FrameScreenViewProps = {
  readonly frame: FrameState;
  readonly title: JSX.Element;
};

function shuffleSetup(model: GameSessionScreenModel): Promise<void> {
  model.privateSetup.random();
  return Promise.resolve();
}

function frameTitle(frame: FrameState, title: JSX.Element) {
  return frame.model.otherGame() ||
    framePlays(frame.model.current()?.status ?? 'none')
    ? (frame.shown.name() ?? title)
    : title;
}

function framePhase({ model, opening }: FrameState): FramePhase {
  const status = model.current()?.status ?? 'none';
  if (opening() && !framePlays(status)) return 'opening';
  return model.startingFromEntry() && status === 'configuring'
    ? 'none'
    : status;
}

function FrameScreenView(props: FrameScreenViewProps): JSX.Element {
  const frame = props.frame;
  const model = frame.model;
  return (
    <frame.Screen
      title={frameTitle(frame, props.title)}
      goal={frame.shown.goal()}
      ruleReminder={frame.shown.ruleReminder()}
      otherGame={frame.other.notice()}
      phase={framePhase(frame)}
      onLearn={frame.firstGameLesson()}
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
      onShare={frame.chrome.onShare}
      entry={model.entry()}
      sides={model.sides()}
      opponents={frame.opponents()}
      setup={frame.setup()}
      table={frame.table()}
      play={frame.play()}
      playSetup={frame.playSetup()}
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
      canFlip={frame.shown.canFlip()}
      people={PEOPLE}
      onChoose={frame.draft.choose}
      onReady={model.ready}
      onStartTable={model.startTable()}
      onStartBots={frame.draft.start}
      onChallenge={frame.draft.challenge}
      onRandomSetup={() => shuffleSetup(model)}
      onChooseSetup={model.chooseSetup}
      onBack={frame.leave.back}
      onSeek={frame.reviewed.seek}
      onReturnLive={frame.review.returnLive}
      onReviewing={frame.review.setReviewing}
      onSelectRecord={frame.review.select}
      onOpenHistory={() => model.openHistory?.()}
    />
  );
}

function GameSessionFrame(props: FrameProps): JSX.Element {
  const frame = useFrameState(props);
  const presentation = useGamePresentation();
  const localTurn = () => {
    const game = frame.model.current();
    return game && gameSessionSharesBoard(game)
      ? presentation(game.fen).sideLabel(game.turn)
      : undefined;
  };
  const screen = () => <FrameScreenView frame={frame} title={props.title} />;
  return (
    <>
      {frame.other.title()}
      <ModeScreens navigation={frame.leave} setup={screen} play={screen} />
      <HintMarks cells={frame.review.live() ? frame.live.marks() : []} />
      <FrameConfirmDialog
        botTakeback={frame.model.current()?.mode === 'vs-bot'}
        confirm={frame.confirm}
        onChoose={frame.model.choose}
        drawnByResigning={frame.model.sides().length > 2}
        resignMessage={frame.leave.resignMessage()}
        localTurn={localTurn()}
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
  onStandings?: (() => void) | undefined;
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
          onStandings={props.onStandings}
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
    { history: props.onHistory, standings: props.onStandings }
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
          gameId={() => props.gameId}
          title={title()}
          onBackFromBoard={props.onBackFromBoard}
          mode={props.mode}
        />
      </DecisionGate>
    </>
  );
}
