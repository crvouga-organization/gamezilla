import { ChessGame } from '@pkgs/chess-board-core-shared-ts/game';
import { xyToSquare } from '@pkgs/chess-board-core-shared-ts/geometry';
import type {
  BoardOrientation,
  Move,
  Square,
} from '@pkgs/chess-board-core-shared-ts/types';
import type { MotionPolicy } from '@pkgs/chess-board-root-shared-ts/board-motion';
import { resolveMotionPolicy } from '@pkgs/chess-board-root-shared-ts/board-motion';
import {
  defaultBoardTheme,
  mergeBoardTheme,
} from '@pkgs/chess-board-root-shared-ts/board-theme';
import type { ChessBoardProps } from '@pkgs/chess-board-root-shared-ts/chess-board-types';
import { defaultCursorSquare } from '@pkgs/chess-board-root-shared-ts/keyboard-nav';
import type { PieceAnimator } from '@pkgs/chess-board-root-shared-ts/piece-animator';
import { createPieceAnimator } from '@pkgs/chess-board-root-shared-ts/piece-animator';
import {
  createHoverSquare,
  createPieceDrag,
} from '@pkgs/chess-board-root-shared-ts/piece-drag';
import type { PointerSession } from '@pkgs/chess-board-root-shared-ts/pointer-session';
import { createPointerSession } from '@pkgs/chess-board-root-shared-ts/pointer-session';
import { afterPaint, type FramePort } from '@pkgs/clock-client-ts/solid';
import type { Timers } from '@pkgs/clock-shared-ts/types';
import type { GameCuePort } from '@pkgs/turn-game-client-ts/game-cue-port';
import { observeElementResize } from '@pkgs/ui-root-client-ts/observe-element-resize';
import { useOptionalColorScheme } from '@pkgs/ui-root-client-ts/theme-context';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  untrack,
} from 'solid-js';
import { watchBoardInput } from './board-input-lifecycle';
import { useBoardMotionEnvironment } from './board-motion-context';
import styles from './chess-board/chess-board.module.css';
import { createBoardKeyHandler } from './chess-board-keys';
import { BoardPointer } from './chess-board-pointer';
import { createChessBoardSounds } from './chess-board-sounds';
import type { UserShapes } from './chess-board-user-shapes';
import { createUserShapes } from './chess-board-user-shapes';
import { beginReview } from './chess-review-input';
import type { ChessBoardModel } from './create-chess-board-model';
import { createChessBoardModel } from './create-chess-board-model';

export type BoardController = {
  readonly model: ChessBoardModel;
  readonly session: PointerSession;
  readonly animator: PieceAnimator;
  readonly setHost: (el: HTMLElement) => void;
  readonly setHover: (el: HTMLElement) => void;
  readonly boardPx: Accessor<number>;
  readonly cursor: Accessor<Square>;
  readonly orientation: Accessor<BoardOrientation>;
  readonly motion: Accessor<MotionPolicy>;
  readonly theme: Accessor<ReturnType<typeof mergeBoardTheme>>;
  readonly userShapes: UserShapes;
  readonly arrows: Accessor<ReturnType<UserShapes['arrows']>>;
  readonly cancelPress: () => void;
  readonly turn: () => void;
  readonly onKeyDown: (event: KeyboardEvent) => void;
  readonly activateSquare: (square: Square) => void;
  readonly onSquareFocus: (square: Square) => void;
  readonly focusSquare: (square: Square) => void;
};

const ELEMENT_LAYOUT_EVENT = 'ui-testing:element-layout';

export function normalizeBoardSize(width: number): number {
  return Number.isFinite(width) && width > 0 ? width : 0;
}

export function useBoardPx(
  el: Accessor<HTMLElement | undefined>,
  sizeProp: Accessor<number | undefined>
): Accessor<number> {
  const [measured, setMeasured] = createSignal(0);
  createEffect(
    () => ({ fixed: sizeProp(), node: el() }),
    ({ fixed, node }) => {
      if (fixed !== undefined) {
        setMeasured(normalizeBoardSize(fixed));
        return;
      }
      if (node === undefined) return;
      const apply = (width: number): void => {
        setMeasured(normalizeBoardSize(width));
      };
      const onLayout = (): void => {
        apply(node.offsetWidth || node.getBoundingClientRect().width);
      };
      const stopResize = observeElementResize(node, (entry) => {
        const raw =
          entry?.borderBoxSize[0]?.inlineSize ??
          (entry?.contentRect.width ?? 0) + 2 * node.clientLeft;
        apply(
          raw > 0 ? raw : node.offsetWidth || node.getBoundingClientRect().width
        );
      });
      if (typeof ResizeObserver === 'undefined') onLayout();
      node.addEventListener(ELEMENT_LAYOUT_EVENT, onLayout);
      return () => {
        stopResize();
        node.removeEventListener(ELEMENT_LAYOUT_EVENT, onLayout);
      };
    }
  );
  return () => {
    const fixed = sizeProp();
    if (fixed !== undefined) return normalizeBoardSize(fixed);
    return measured();
  };
}

function createUserShapesFor(props: ChessBoardProps): UserShapes {
  return createUserShapes({
    get onToggle() {
      return props.onUserMark;
    },
    onChange: (shapes) => {
      props.onUserArrowsChange?.(
        shapes.flatMap((s) =>
          s.kind === 'arrow'
            ? [
                {
                  from: s.from,
                  to: s.to,
                  color: s.color,
                  ...(s.id !== undefined ? { id: s.id } : {}),
                },
              ]
            : []
        )
      );
    },
  });
}

function createMotion(props: ChessBoardProps) {
  const env = useBoardMotionEnvironment();
  const motion = createMemo(() =>
    resolveMotionPolicy({
      enabled: props.animations !== false,
      durationMs: props.animationDurationMs,
      prefersReducedMotion: env.prefersReducedMotion(),
      lowEnd: env.lowEnd,
      canAnimate: env.animate !== null && !env.hidden(),
    })
  );
  const animator = createPieceAnimator({
    animate: () => (untrack(env.hidden) ? null : env.animate),
    paintedTransform: env.paintedTransform,
  });
  createEffect(
    () => motion().slides,
    (slides) => {
      if (!slides) animator.dispose();
    }
  );
  onCleanup(animator.dispose);
  return { motion, animator, hidden: env.hidden };
}

function createMoveDelivery(args: {
  readonly frame?: FramePort | undefined;
  readonly timers: Timers;
  readonly fen: Accessor<string | undefined>;
  readonly fenSyncKey: Accessor<number | undefined>;
  readonly onMove: (move: Move) => void;
}): (move: Move) => void {
  const queued: Move[] = [];
  let stop = (): void => undefined;
  let scheduled = false;
  const clear = (): void => {
    stop();
    stop = () => undefined;
    scheduled = false;
    queued.length = 0;
  };
  onCleanup(clear);
  createEffect(
    () => [args.fen(), args.fenSyncKey()] as const,
    ([fen, key], previous) => {
      if (previous && (fen !== previous[0] || key !== previous[1])) clear();
    }
  );
  const deliver = (): void => {
    stop = () => undefined;
    scheduled = false;
    for (const next of queued.splice(0, queued.length)) {
      args.onMove(next);
    }
  };
  return (move) => {
    if (!args.frame?.synchronizedWithPaint) {
      args.onMove(move);
      return;
    }
    queued.push(move);
    if (scheduled) return;
    scheduled = true;
    stop = afterPaint(args.frame, args.timers, deliver);
  };
}

function createModel(args: {
  props: ChessBoardProps;
  motion: Accessor<MotionPolicy>;
  timers: Timers;
  frame?: FramePort | undefined;
  boardPx: Accessor<number>;
  cues: GameCuePort;
  onIllegal: () => void;
}): ChessBoardModel {
  const { props, motion, timers, frame, cues, onIllegal } = args;
  const deliverMove = createMoveDelivery({
    frame,
    timers,
    fen: () => props.fen,
    fenSyncKey: () => props.fenSyncKey,
    onMove: (m) => props.onMove?.(m),
  });
  return createChessBoardModel({
    game: untrack(() => new ChessGame(props.fen, props.variantStudy)),
    fen: () => props.fen,
    fenSyncKey: () => props.fenSyncKey,
    interactive: () =>
      props.interactive !== false &&
      args.boardPx() >= 196 &&
      args.boardPx() <= 16384,
    animated: () => motion().slides,
    moveDurationMs: () => motion().durationMs,
    onMove: deliverMove,
    onIllegal,
    sounds: createChessBoardSounds(() => props.sound !== false, cues),
    soundEnabled: () => props.sound !== false,
    endSound: () => props.endSound !== false,
    arrival: () => props.arrival,
    orientation: () => props.orientation ?? 'white',
    timers,
    premoves: () => !!props.premoves,
    seat: () =>
      props.premoves === 'white'
        ? 'w'
        : props.premoves === 'black'
          ? 'b'
          : null,
    autoPromoteQueen: () => props.autoPromoteQueen === true,
    playerColor: () =>
      props.premoves
        ? (props.premoves === true
            ? (props.orientation ?? 'white')
            : props.premoves) === 'white'
          ? 'w'
          : 'b'
        : null,
  });
}

type Input = {
  readonly setHover: (el: HTMLElement) => void;
  readonly cursor: Accessor<Square>;
  readonly setCursor: (square: Square) => void;
  readonly cancelPress: () => void;
  readonly onKeyDown: (event: KeyboardEvent) => void;
};

type InputParts = Pick<
  BoardController,
  'model' | 'session' | 'animator' | 'boardPx' | 'orientation' | 'motion'
> & {
  readonly userShapes: UserShapes;
  readonly setTouch: (t: boolean) => void;
  readonly hidden: Accessor<boolean>;
};

type InputArgs = {
  readonly props: ChessBoardProps;
  readonly host: Accessor<HTMLElement | undefined>;
  readonly parts: InputParts;
  readonly cues: GameCuePort;
  readonly turn: () => void;
};

function createBoardPointer(
  args: InputArgs,
  hoverEl: Accessor<HTMLElement | undefined>,
  setCursor: (square: Square) => void
): BoardPointer {
  const { props, parts } = args;
  const drag = createPieceDrag({
    piece: styles['piece'] ?? '',
    avatar: styles['avatar'] ?? '',
    avatarTouch: styles['avatarTouch'] ?? '',
    lifted: styles['lifted'] ?? '',
  });
  onCleanup(drag.dispose);
  return new BoardPointer({
    review: (square, e, box) =>
      props.onBrowse
        ? beginReview(
            { props, model: parts.model, turn: args.turn },
            square,
            e,
            box
          )
        : undefined,
    boardPx: () => untrack(parts.boardPx),
    orientation: () => untrack(parts.orientation),
    enableUserArrows: () => untrack(() => props.enableUserArrows === true),
    session: parts.session,
    actions: parts.model.actions,
    userShapes: parts.userShapes,
    setCursor,
    drag,
    hover: createHoverSquare(
      hoverEl,
      styles['hoverTouch'] ?? '',
      (col, row) => {
        if (props.highlightLegalMoves === false) return false;
        const square = xyToSquare(col, row, 8, parts.orientation());
        return (
          square !== null &&
          parts.model.interaction().legalTargets.includes(square)
        );
      }
    ),
    animator: parts.animator,
    motion: () => untrack(parts.motion),
    cues: args.cues,
    dragActiveClass: styles['dragActive'] ?? '',
    setTouch: parts.setTouch,
  });
}

function createInput(args: InputArgs): Input {
  const { props, parts } = args;
  const [hoverEl, setHover] = createSignal<HTMLElement | undefined>();
  const [cursor, setCursor] = createSignal(
    defaultCursorSquare(untrack(parts.orientation))
  );
  const pointer = createBoardPointer(args, hoverEl, setCursor);
  watchBoardInput(props, parts, pointer);
  createEffect(
    () => args.host(),
    (node) => (node === undefined ? undefined : pointer.attach(node))
  );
  const onKeyDown = createBoardKeyHandler({
    host: args.host,
    orientation: parts.orientation,
    session: parts.session,
    cursor,
    setCursor,
    clearAnnotations: parts.userShapes.clear,
    cancel: () => {
      pointer.cancelPress();
      parts.userShapes.abort();
      parts.model.actions.cancelAll();
    },
  });
  return {
    setHover,
    cursor,
    setCursor,
    onKeyDown,
    cancelPress: () => pointer.cancelPress(),
  };
}

function createBoardTheme(
  props: ChessBoardProps
): Accessor<ReturnType<typeof mergeBoardTheme>> {
  const colorScheme = useOptionalColorScheme();
  return createMemo(() => {
    const scheme = colorScheme?.() ?? 'dark';
    return mergeBoardTheme(defaultBoardTheme(scheme), props.theme, scheme);
  });
}

function createBoardArrows(
  props: ChessBoardProps,
  userShapes: UserShapes
): Accessor<ReturnType<UserShapes['arrows']>> {
  return createMemo(() => [...(props.arrows ?? []), ...userShapes.arrows()]);
}

function createTouchTrackedModel(args: {
  readonly props: ChessBoardProps;
  readonly motion: Accessor<MotionPolicy>;
  readonly timers: Timers;
  readonly frame?: FramePort | undefined;
  readonly boardPx: Accessor<number>;
  readonly cues: GameCuePort;
}): {
  readonly model: ChessBoardModel;
  readonly setTouch: (touch: boolean) => void;
} {
  let touch = false;
  const model = createModel({
    props: args.props,
    motion: args.motion,
    timers: args.timers,
    frame: args.frame,
    boardPx: args.boardPx,
    cues: args.cues,
    onIllegal: () => {
      if (touch && args.props.sound === false) args.cues.feel?.('refused');
    },
  });
  return {
    model,
    setTouch: (next) => {
      touch = next;
    },
  };
}

function createSquareActions(args: {
  readonly setCursor: (square: Square) => void;
  readonly userShapes: UserShapes;
  readonly session: PointerSession;
  readonly host: Accessor<HTMLElement | undefined>;
}): Pick<BoardController, 'activateSquare' | 'onSquareFocus' | 'focusSquare'> {
  const { setCursor, userShapes, session, host } = args;
  return {
    activateSquare: (square) => {
      setCursor(square);
      userShapes.clear();
      session.down(square);
      session.up(square);
    },
    onSquareFocus: setCursor,
    focusSquare: (square) => {
      setCursor(square);
      host()?.querySelector<HTMLElement>(`[data-square="${square}"]`)?.focus();
    },
  };
}

function turnBoard(model: ChessBoardModel, rotate: () => void) {
  return () => {
    model.actions.cancelAll();
    rotate();
  };
}

type ControllerOptions = {
  readonly props: ChessBoardProps;
  readonly timers: Timers;
  readonly frame?: FramePort | undefined;
  readonly cues: GameCuePort;
  readonly turn: () => void;
};
export function createBoardController(
  args: ControllerOptions
): BoardController {
  const { props, turn: rotate, ...ports } = args;
  const [host, setHost] = createSignal<HTMLElement | undefined>();
  const boardPx = useBoardPx(host, () => props.size);
  const orientation = () => props.orientation ?? 'white';
  const { motion, animator, hidden } = createMotion(props);
  const { model, setTouch } = createTouchTrackedModel({
    props,
    motion,
    boardPx,
    ...ports,
  });
  const session = createPointerSession(model.actions);
  const userShapes = createUserShapesFor(props);
  const turn = turnBoard(model, rotate);
  const input = createInput({
    turn,
    props,
    host,
    cues: ports.cues,
    parts: {
      model,
      session,
      animator,
      boardPx,
      orientation,
      motion,
      hidden,
      userShapes,
      setTouch,
    },
  });
  return {
    model,
    session,
    animator,
    setHost,
    setHover: input.setHover,
    boardPx,
    cursor: input.cursor,
    orientation,
    motion,
    theme: createBoardTheme(props),
    userShapes,
    arrows: createBoardArrows(props, userShapes),
    onKeyDown: input.onKeyDown,
    turn,
    cancelPress: input.cancelPress,
    ...createSquareActions({
      setCursor: input.setCursor,
      userShapes,
      session,
      host,
    }),
  };
}
