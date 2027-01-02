import { createSteadyProps } from '@platform/clock-client/steady';
import type {
  GameFrameAction,
  GameFrameBoardProps,
  GameFrameBoardSession,
} from '@platform/turn-game-shared/game-frame';
import type {
  GameArrival,
  GameSimulationControls,
} from '@platform/turn-game-shared/game-presentation';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import {
  type SpaceSessionStatus,
  useSpaceSessionStatus,
} from '@platform/ui-semantic-client/semantic-session';
import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import {
  gameSessionPlayingSide,
  gameSessionTerminal,
} from '@product/game-session-shared/game-session-state';
import type { TurnOperation } from '@product/game-ui-client/game-command';
import { usePerspective } from '@product/space-ui-client/visit';
import { useGameCuePort } from '@product/turn-game-client/game-cue-port';
import { useGamePresentation } from '@product/turn-game-client/turn-games-context';
import { type JSX, mergeProps } from '@solidjs/web';
import {
  type Accessor,
  createMemo,
  createSignal,
  merge,
  Show,
  untrack,
} from 'solid-js';
import { browsePly } from './browse-ply';
import { ConfirmedSimulationProvider } from './confirmed-simulation';
import { frameTable } from './game-frame-table';
import type { FrameStatus } from './game-frame-view-types';
import { gameSessionCanMove, livePlayerSide } from './game-session-can-move';
import { useSeatNames } from './game-session-status';
import { useBoardTargetPreview } from './use-board-target-preview';
import type { GameSessionReview } from './use-game-session-review';
import type {
  GameSessionFrameModel,
  GameSessionScreenModel,
} from './use-game-session-screen';

export const BOARD_TEST_ID = 'game-session-board';

type SimulationSource = GameSessionScreenModel['simulation']['confirmed'];

type FrameBoardModel = GameSessionFrameModel &
  Pick<GameSessionScreenModel, 'ownHand' | 'ownCommitment' | 'choose'> & {
    readonly privateSetup: Pick<GameSessionScreenModel['privateSetup'], 'own'>;
    readonly simulation: Pick<
      GameSessionScreenModel['simulation'],
      'active' | 'controls' | 'position'
    > & { readonly confirmed?: SimulationSource };
  };

function gestureChoice(
  model: FrameBoardModel,
  action: string
): GameSessionInput {
  const game = model.current();
  const ply = game?.moves.length ?? 0;
  const side = model.mySide();
  return side !== null && game?.awaiting.includes(side) === true
    ? { operation: 'commit', commitment: action, ply }
    : { operation: 'move', uci: action, ply };
}

export function gameSessionDrawToAnswer(model: GameSessionFrameModel): boolean {
  const game = model.current();
  if (game === null || model.mySide() === null || !model.canPlay())
    return false;
  const offer = game.drawOfferedBy;
  return (
    offer !== '' &&
    offer !== model.myId() &&
    !game.drawAcceptedBy.includes(model.myId())
  );
}

export type FrameBoard = {
  readonly confirmed?: Accessor<SimulationSource | undefined>;
  readonly session: Accessor<GameFrameBoardSession<JSX.Element> | null>;
  readonly position: Accessor<string>;
  readonly interactive: Accessor<boolean>;
  readonly orientation: Accessor<GameSide>;
};

type BoardState = {
  readonly position: Accessor<string>;
  readonly interactive: Accessor<boolean>;
  readonly orientation: Accessor<GameSide>;
  readonly syncKey: Accessor<number>;
  readonly arrival: Accessor<GameArrival | null>;
  readonly suggested: Accessor<string | null>;
  readonly onAction: (action: string) => void;
};

function frameBoardSimulationProps(
  model: FrameBoardModel,
  review: GameSessionReview
) {
  const simulation = model.simulation;
  return {
    get simulation() {
      return review.live() && simulation.active()
        ? simulation.controls()
        : undefined;
    },
    get playedMoves() {
      return review.live() && simulation.active()
        ? undefined
        : review.playedMoves();
    },
    get lastAction() {
      return review.live() && simulation.active() ? null : review.lastAction();
    },
  };
}

function frameBoardOwnProps(model: FrameBoardModel, review: GameSessionReview) {
  const live = (): boolean => review.live();
  return {
    get setup() {
      return model.privateSetup.own();
    },
    get hand() {
      return live() ? model.ownHand() : null;
    },
    get committed() {
      return live() ? (model.current()?.committed ?? []) : [];
    },
    get commitment() {
      return live() ? model.ownCommitment() : null;
    },
    get drawToAnswer() {
      return live() && gameSessionDrawToAnswer(model);
    },
    get livePlayer() {
      return model.simulation.active() ? null : livePlayerSide(model, review);
    },
    get finalPosition() {
      const game = review.game();
      return game !== null && gameSessionTerminal(game) ? game.fen : undefined;
    },
    get viewer() {
      const side = model.mySide();
      if (side === null) return null;
      const game = model.current();
      return live() && game ? gameSessionPlayingSide(game, model.myId()) : side;
    },
  };
}

function frameBoardSeats(
  model: FrameBoardModel,
  names: ReturnType<typeof useSeatNames>
) {
  const game = model.current();
  if (game === null) return [];
  return game.sides.map((side) => ({
    side,
    name: names[side](),
    ...(game[side].kind === 'bot' ? { bot: game.difficulty[side] } : {}),
  }));
}

function frameBoardStateProps(state: BoardState) {
  return {
    get position() {
      return state.position();
    },
    get orientation() {
      return state.orientation();
    },
    get interactive() {
      return state.interactive();
    },
    get syncKey() {
      return state.syncKey();
    },
    get arrival() {
      return state.arrival();
    },
    get suggested() {
      return state.suggested();
    },
    onAction: state.onAction,
    testId: BOARD_TEST_ID,
  };
}

export function useDeviceBoardProps(
  board: GameFrameBoardProps,
  canFlip: () => boolean = () => false
): GameFrameBoardProps {
  const session = useSpaceSessionStatus();
  return createSteadyProps(
    session ? deviceBoardProps(board, canFlip, session) : board
  );
}

function deviceBoardProps(
  board: GameFrameBoardProps,
  canFlip: () => boolean,
  session: SpaceSessionStatus
): GameFrameBoardProps {
  const canSendLive = () => !(session.liveReadOnly ?? session.readOnly);
  const simulation = createMemo<GameSimulationControls | undefined>(() => {
    const controls = board.simulation;
    if (!controls) return undefined;
    if (canSendLive())
      return {
        ...controls,
        onInput: (side, input) => {
          if (canSendLive()) controls.onInput(side, input);
        },
        ...(controls.claim && {
          claim: () => {
            if (canSendLive()) controls.claim?.();
          },
        }),
      };
    return {
      paused: controls.paused,
      stale: controls.stale,
      sides: [],
      onInput: () => {},
      onRelease: controls.onRelease,
    };
  });
  const orientation = usePerspective(
    () => board.orientation,
    canFlip,
    () => (simulation()?.sides.length ?? 0) > 0
  );
  return mergeProps(board, {
    get orientation() {
      return orientation();
    },
    get livePlayer() {
      return session.readOnly ? null : board.livePlayer;
    },
    get interactive() {
      return !session.readOnly && board.interactive;
    },
    get simulation() {
      return simulation();
    },
    onAction: (action: string) => {
      if (!session.readOnly) board.onAction(action);
    },
  });
}

function useFrameBoardProps(
  model: FrameBoardModel,
  review: GameSessionReview,
  state: BoardState
): GameFrameBoardProps {
  const names = useSeatNames(model);
  const targetPreview = useBoardTargetPreview(() => {
    const game = model.current();
    return {
      gameId: game?.id ?? null,
      mySide: model.mySide(),
      turn: game?.turn ?? null,
      active:
        review.live() &&
        game !== null &&
        game.status === 'active' &&
        !gameSessionTerminal(game),
      canSend: state.interactive(),
    };
  });
  return mergeProps(
    frameBoardSimulationProps(model, review),
    frameBoardStateProps(state),
    frameBoardOwnProps(model, review),
    {
      get seats() {
        return frameBoardSeats(model, names);
      },
      get opponentAim() {
        return targetPreview.opponentAim();
      },
      onAimPreview: targetPreview.onAimPreview,
    }
  );
}

function reviewNavigation(
  review: GameSessionReview,
  enabled: Accessor<boolean>
) {
  return {
    get onBrowse() {
      if (!enabled()) return undefined;
      return browsePly(
        review.displayedPly(),
        review.game()?.moves.length ?? 0,
        review.seek
      );
    },
  };
}

export function useFrameBoard(
  model: FrameBoardModel,
  review: GameSessionReview,
  arrival: Accessor<GameArrival | null>,
  suggested: Accessor<string | null>
): FrameBoard {
  const presentation = useGamePresentation();
  const cues = useGameCuePort();
  const simulation = model.simulation;
  const [reset, setReset] = createSignal(0);
  const position = createMemo(() =>
    review.live() && simulation.active()
      ? (simulation.position() ?? review.fen())
      : review.fen()
  );
  const interactive = createMemo(() => gameSessionCanMove(model, review));
  const orientation = createMemo(
    () =>
      frameTable(model.current()?.sides ?? [], model.mySide()).near ?? 'white'
  );
  const props = useDeviceBoardProps(
    merge(
      useFrameBoardProps(model, review, {
        position,
        interactive,
        orientation,
        syncKey: reset,
        arrival,
        suggested,
        onAction: (action) => {
          void model.choose(gestureChoice(model, action)).catch(() => {
            cues.play('refused');
            setReset((value) => value + 1);
          });
        },
      }),
      reviewNavigation(
        review,
        () =>
          review.reviewing() && presentation(position()).directBoard === true
      )
    ),
    () => presentation(model.current()?.fen ?? position()).canFlip
  );
  const frame = createMemo(() => {
    const game = model.current();
    return game === null ? null : presentation(game.fen).frame;
  });
  const session = createMemo(() => {
    const current = frame();
    return current === null ? null : untrack(() => current.createBoard(props));
  });
  const confirmed = () =>
    review.live() && model.mySide() !== null ? simulation.confirmed : undefined;
  return { session, position, interactive, orientation, confirmed };
}

export function frameActionItems(
  actions: readonly GameFrameAction[],
  testId: string
) {
  const boardActions: TurnOperation[] = [];
  const sessionActions: TurnOperation[] = [];
  for (const action of actions) {
    const group =
      action.intent === 'take-control' ? sessionActions : boardActions;
    group.push({
      id: action.id,
      label: action.label,
      intent: action.intent,
      testId: testId + '-' + action.id,
      run: action.run,
      enabled: action.enabled,
      selected: action.selected,
    });
  }
  return { boardActions, sessionActions };
}

export function useBoardLineStatus(
  status: Accessor<FrameStatus | null>,
  board: FrameBoard,
  playing: Accessor<boolean>
): Accessor<FrameStatus | null> {
  const line = createMemo(() =>
    playing() ? (board.session()?.line?.() ?? null) : null
  );
  return createMemo(() => {
    const current = status();
    const words = line();
    return current === null || words === null
      ? current
      : { ...current, description: words, plainTurn: false };
  });
}

/** The board the frame mounted and, under it, the board's own controls. */
export function FrameBoardMount(props: { board: FrameBoard }): JSX.Element {
  const device = useSpaceSessionStatus();
  return (
    <Show when={props.board.session()} keyed>
      {(session) => (
        <>
          <ConfirmedSimulationProvider source={props.board.confirmed?.()}>
            <session.Board />
          </ConfirmedSimulationProvider>
          <Show when={!device?.readOnly && session.controls} keyed>
            {(Controls) => <Controls />}
          </Show>
        </>
      )}
    </Show>
  );
}
