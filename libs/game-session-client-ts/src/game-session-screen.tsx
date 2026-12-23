import {
  gameSessionAwaitingSetup,
  gameSessionSetupReadySides,
  gameSessionSharesBoard,
  type PlayMode,
} from '@libs/game-session-shared-ts/game-session-state';
import { DecisionGate } from '@libs/permissions-client-ts/decision-gate';
import { UserProfileAvatar } from '@libs/profile-client-ts/user-profile-avatar';
import { UserUsername } from '@libs/profile-client-ts/user-username';
import { ModeScreens } from '@libs/spaces-client-ts/mode-screens';
import { useSpaceRoomSessionId } from '@libs/spaces-client-ts/space-room-context';
import { useSpaceScreenChrome } from '@libs/spaces-client-ts/space-screen-chrome';
import {
  DefineBackButton,
  useGameChoicesName,
} from '@libs/spaces-client-ts/spaces-nav-context';
import type { CompanionFacts } from '@pkgs/game-companion-shared-ts/companion-session';
import { useGamePresentation } from '@pkgs/turn-game-client-ts/turn-games-context';
import type { JSX } from '@solidjs/web';
import {
  createEffect,
  createMemo,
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
import type {
  FrameConnection,
  FramePeople,
  FramePlaySetup,
} from './game-frame-view-types';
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
import { useBotDraft } from './use-bot-draft';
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
    name: (): string | undefined => shown().name(),
    goal: (): string | undefined => shown().goal?.(),
    ruleReminder: (): string | undefined => shown().ruleReminder?.(),
    playfield: () => shown().frame.playfield,
    directBoard: () => shown().directBoard,
    canFlip: () => shown().canFlip,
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
      canCancel: () => play().canCancel,
    }
  );
}

function useBoardConfirm(model: GameSessionScreenModel) {
  const confirm = createFrameConfirm();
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

function useFrameState(props: FrameProps) {
  const model = untrack(() => props.model);
  const review = useGameSessionReview(model);
  const heard = useHeardTable(model);
  const live = useLiveCompanion(model);
  const reviewed = useFrameReview(model, review);
  const board = useFrameBoard(model, review, heard.arrival, () =>
    review.live() ? live.pointed() : reviewed.pointed(review.displayedPly())
  );
  const refusal = useRefusalText();
  const status = useStageStatus(model, board);
  const draft = useBotDraft(
    model,
    untrack(() => props.mode)
  );
  const setup = useFrameSetup(draft.model);
  const opponents = useFrameOpponents(model);
  const table = useFrameTable(model, board);
  const play = useFramePlay(model, board, review.live);
  const playSetup = useFramePlaySetup(model);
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
    draft,
    reviewed,
    board,
    refusal,
    status,
    setup,
    opponents,
    table,
    play,
    playSetup,
    result,
    next,
    record,
    boardState,
    shown,
    other,
    Screen,
    leave,
    confirm: useBoardConfirm(model),
    connection,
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

function framePhase(model: GameSessionScreenModel) {
  const status = model.current()?.status ?? 'none';
  return model.startingFromEntry() && status === 'configuring'
    ? 'none'
    : status;
}

function frameScreenError(frame: FrameState): string {
  return frame.refusal(frame.model.error(), frame.model.current()?.fen);
}

function FrameScreenView(props: FrameScreenViewProps): JSX.Element {
  const chrome = useSpaceScreenChrome();
  return (
    <props.frame.Screen
      title={frameTitle(props.frame, props.title)}
      goal={props.frame.shown.goal()}
      ruleReminder={props.frame.shown.ruleReminder()}
      otherGame={props.frame.other.notice()}
      phase={framePhase(props.frame.model)}
      confirm={props.frame.confirm}
      viewerSide={props.frame.model.mySide()}
      watchers={props.frame.heard.watchers()}
      connection={props.frame.connection()}
      error={frameScreenError(props.frame)}
      stopped={props.frame.model.simulation.error()}
      onReopen={() => props.frame.model.simulation.restart()}
      status={props.frame.status()}
      canCreate={props.frame.model.canCreate()}
      quickStart={props.frame.model.quickStart()}
      onShare={chrome.onShare}
      entry={props.frame.model.entry()}
      sides={props.frame.model.sides()}
      opponents={props.frame.opponents()}
      setup={props.frame.setup()}
      table={props.frame.table()}
      play={props.frame.play()}
      playSetup={props.frame.playSetup()}
      result={props.frame.leave.exiting() ? null : props.frame.result()}
      next={props.frame.next()}
      record={props.frame.record()}
      companion={props.frame.live.companion()}
      boardTip={props.frame.boardTip()}
      companionFacts={props.frame.companionFacts()}
      gameKey={props.frame.model.current()?.id}
      companionReview={props.frame.reviewed.review()}
      board={<FrameBoardMount board={props.frame.board} />}
      setupBoard={<GameSessionSetupBoard model={props.frame.model} />}
      boardState={props.frame.boardState()}
      playfield={props.frame.shown.playfield()}
      directBoard={props.frame.shown.directBoard()}
      canFlip={props.frame.shown.canFlip()}
      people={PEOPLE}
      onChoose={props.frame.draft.choose}
      onReady={props.frame.model.ready}
      onStartTable={props.frame.model.startTable()}
      onStartBots={props.frame.draft.start}
      onChallenge={props.frame.draft.challenge}
      onRandomSetup={() => shuffleSetup(props.frame.model)}
      onChooseSetup={props.frame.model.chooseSetup}
      onBack={props.frame.leave.back}
      onSeek={props.frame.reviewed.seek}
      onReturnLive={props.frame.review.returnLive}
      onReviewing={props.frame.review.setReviewing}
      onSelectRecord={props.frame.review.select}
      onOpenHistory={() => props.frame.model.openHistory?.()}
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
      <FrameConfirmDialog
        botTakeback={frame.model.current()?.mode === 'vs-bot'}
        confirm={frame.confirm}
        onChoose={frame.model.choose}
        beforeGame={frame.model.current()?.status === 'configuring'}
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
    untrack(() => props.mode),
    () => props.onBack(),
    () => props.gameId,
    () => props.onHistory?.()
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
