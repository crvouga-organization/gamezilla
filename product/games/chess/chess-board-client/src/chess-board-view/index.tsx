import '@platform/ui-client/game-surface-tokens.css';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { useOptionalColorScheme } from '@platform/ui-client/theme-context';
import { dataAttrs } from '@platform/ui-shared/component-id';
import {
  indexFromSquare,
  squareFromIndex,
} from '@product/chess-board-core-shared/geometry';
import { pieceCode } from '@product/chess-board-core-shared/position';
import {
  chessBoardLiveRegionTestId,
  DEFAULT_CHESS_BOARD_TEST_ID,
} from '@product/chess-board-core-shared/probe';
import { speakMove } from '@product/chess-board-core-shared/speak-move';
import type {
  Move,
  Position,
  Square,
} from '@product/chess-board-core-shared/types';
import { boardThemeToCssVars } from '@product/chess-board-shared/board-theme';
import type { ChessBoardProps } from '@product/chess-board-shared/chess-board-types';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createMemo,
  createSignal,
  createUniqueId,
  untrack,
} from 'solid-js';
import styles from '../chess-board/chess-board.module.css';
import { ChessBoardBackground } from '../chess-board-background/index';
import type { BoardController } from '../chess-board-controller';
import { ChessBoardFeedback } from '../chess-board-feedback/index';
import { ChessBoardHitGrid } from '../chess-board-hit-grid/index';
import { ChessBoardLiveRegion } from '../chess-board-live-region/index';
import { ChessBoardOverlays } from '../chess-board-overlays/index';
import type { PremoveGhost } from '../chess-board-pieces/index';
import { ChessBoardPieces } from '../chess-board-pieces/index';
import { ChessBoardShapes } from '../chess-board-shapes/index';
import { ChessBoardSquares, squareWashes } from '../chess-board-squares/index';

function findKingSquare(position: Position, color: 'w' | 'b'): Square | null {
  for (let i = 0; i < 64; i += 1) {
    const p = position[i];
    if (p?.type === 'k' && p.color === color) {
      return squareFromIndex(i);
    }
  }
  return null;
}

function useSpokenLastMove(getCtrl: () => BoardController): Accessor<string> {
  const [liveMessage, setLiveMessage] = createSignal('');
  createSteadyEffect(
    () => getCtrl().model.game(),
    (g) => {
      const move = g.lastMove;
      if (move === null) {
        setLiveMessage('');
        return;
      }
      const piece = g.position[indexFromSquare(move.to)];
      setLiveMessage(
        speakMove({
          move,
          piece: piece ?? null,
          inCheck: g.inCheck,
          isCheckmate: g.isCheckmate,
          isStalemate: g.isStalemate,
          isGameOver: g.isGameOver,
        })
      );
    }
  );
  return liveMessage;
}

function shownPosition(fen: string): string {
  return fen.split(' ').slice(0, 2).join(' ');
}

function markedLastMove(
  props: ChessBoardProps,
  ctrl: BoardController
): Pick<Move, 'from' | 'to'> | null {
  const g = ctrl.model.game();
  if (g.lastMove !== null) return g.lastMove;
  const given = props.lastMove ?? null;
  const fen = props.fen;
  if (given === null || fen === undefined) return null;
  return shownPosition(g.fen) === shownPosition(fen) ? given : null;
}

function useWashes(
  props: ChessBoardProps,
  ctrl: BoardController
): Accessor<readonly string[]> {
  return createMemo(() => {
    const g = ctrl.model.game();
    const ix = ctrl.model.interaction();
    return squareWashes({
      lastMove: markedLastMove(props, ctrl),
      selected: ix.selected ?? ix.dragFrom,
      checkSquare: g.inCheck ? findKingSquare(g.position, g.turn) : null,
      highlightLastMove: props.highlightLastMove !== false,
      premoveSquares: ix.premoves.flatMap((p) => [p.from, p.to]),
    });
  });
}

function usePremoveGhosts(
  ctrl: BoardController
): Accessor<readonly PremoveGhost[]> {
  return createMemo(() => {
    const position = ctrl.model.game().position;
    return ctrl.model.interaction().premoves.flatMap((p) => {
      const piece = position[indexFromSquare(p.from)];
      const code =
        piece === null || piece === undefined
          ? null
          : pieceCode(piece.color, piece.type);
      return code === null ? [] : [{ to: p.to, code }];
    });
  });
}

type BoardBodyArgs = {
  readonly props: ChessBoardProps;
  readonly ctrl: BoardController;
  readonly boardTestId: () => string;
  readonly commandMessage?: Accessor<string> | undefined;
};

function PersonalFeedback(props: { ctrl: BoardController }): JSX.Element {
  const shapes = () => props.ctrl.userShapes;
  const summary = createMemo(() => {
    const start = shapes().start();
    if (start)
      return `Mark from ${start}. Press M again here for a circle or on another square for an arrow.`;
    const queue = props.ctrl.model.interaction().premoves;
    if (queue.length)
      return `Premoves queued. ${queue.map((move) => move.from + ' to ' + move.to).join(', ')}. Escape cancels.`;
    return shapes()
      .shapes()
      .map((mark) =>
        mark.kind === 'circle'
          ? `Circle on ${mark.square}.`
          : `Arrow from ${mark.from} to ${mark.to}.`
      )
      .join(' ');
  });
  const [announcement, announce] = createSignal('');
  createSteadyEffect(summary, (current, previous) => {
    if (current) announce(current);
    else if (previous)
      announce(
        previous.startsWith('Premoves')
          ? 'Premove queue empty.'
          : 'Marks cleared.'
      );
  });
  return (
    <div class={styles['liveRegion']} aria-live="polite" aria-atomic="true">
      {announcement()}
    </div>
  );
}

function BoardVisuals(args: BoardBodyArgs): JSX.Element {
  const game = () => args.ctrl.model.game();
  const ix = () => args.ctrl.model.interaction();
  const liveMessage =
    untrack(() => args.commandMessage) ?? useSpokenLastMove(() => args.ctrl);
  return (
    <>
      <ChessBoardLiveRegion
        testId={chessBoardLiveRegionTestId(args.boardTestId())}
        message={liveMessage}
      />
      <PersonalFeedback ctrl={args.ctrl} />
      <ChessBoardBackground />
      <ChessBoardSquares
        boardTestId={args.boardTestId()}
        orientation={args.ctrl.orientation}
        position={() => game().position}
        washes={useWashes(args.props, args.ctrl)}
        lastArrival={() =>
          args.props.highlightLastMove === false
            ? undefined
            : markedLastMove(args.props, args.ctrl)?.to
        }
        legalTargets={() => ix().legalTargets}
        captureTargets={args.ctrl.model.captureTargets}
        cellHighlights={() => args.props.cellHighlights}
        showCoordinates={() => args.props.showCoordinates !== false}
        boardPx={args.ctrl.boardPx}
        highlightLegalMoves={() => args.props.highlightLegalMoves !== false}
        setHover={args.ctrl.setHover}
      />
      <ChessBoardPieces
        boardTestId={args.boardTestId()}
        orientation={args.ctrl.orientation}
        pieceSet={() => args.props.pieceSet ?? 'carved'}
        rows={args.ctrl.model.rows}
        captureGhost={args.ctrl.model.captureGhost}
        premoveGhosts={usePremoveGhosts(args.ctrl)}
        animator={args.ctrl.animator}
        motion={args.ctrl.motion}
        replacement={() => game().lastMove === null}
        engaged={() => ix().selected !== null || ix().dragFrom !== null}
      />
    </>
  );
}

function browseSquare(
  args: Pick<BoardBodyArgs, 'props' | 'ctrl'>,
  square: Square
) {
  const browse = args.props.onBrowse;
  if (!browse) return false;
  const ix = args.ctrl.model.interaction();
  if (ix.pendingPromotion !== null) return false;
  if (ix.interactive) {
    if (ix.selected !== null || square !== args.props.lastMove?.from)
      return false;
    browse('back');
  } else {
    const left =
      square.charAt(0) < 'e' === (args.ctrl.orientation() === 'white');
    browse(left ? 'back' : 'forward');
  }
  return true;
}

function BoardOverlays(args: BoardBodyArgs): JSX.Element {
  const game = () => args.ctrl.model.game();
  const ix = () => args.ctrl.model.interaction();
  return (
    <>
      <ChessBoardShapes
        boardTestId={args.boardTestId()}
        orientation={args.ctrl.orientation}
        theme={args.ctrl.theme}
        shapes={args.ctrl.userShapes.shapes}
        start={args.ctrl.userShapes.start()}
        drawingEnabled={
          args.props.enableUserArrows === true && ix().pendingPromotion === null
        }
        onToggle={(from, to, brush) => {
          args.ctrl.model.actions.cancelAll();
          args.ctrl.userShapes.toggle(from, to, brush);
        }}
        onClear={args.ctrl.userShapes.clear}
        arrows={args.ctrl.arrows}
        preview={args.ctrl.userShapes.preview}
      />
      <ChessBoardFeedback
        boardTestId={args.boardTestId()}
        orientation={args.ctrl.orientation()}
        theme={args.ctrl.theme()}
        cellFeedback={args.props.cellFeedback}
      />
      <ChessBoardHitGrid
        boardTestId={args.boardTestId()}
        orientation={args.ctrl.orientation()}
        onSquareFocus={(square) => args.ctrl.onSquareFocus(square)}
        onSquareActivate={(square) => {
          if (!browseSquare(args, square)) args.ctrl.activateSquare(square);
        }}
        interactive={
          (ix().interactive || !!args.props.onBrowse) &&
          ix().pendingPromotion === null
        }
        browsing={!ix().interactive && !!args.props.onBrowse}
        cursor={args.ctrl.cursor()}
        position={() => game().position}
        selected={() => ix().selected ?? ix().dragFrom}
        legalTargets={() => ix().legalTargets}
        cellFeedback={() => args.props.cellFeedback}
      />
      <ChessBoardOverlays
        ctrl={args.ctrl}
        boardTestId={args.boardTestId}
        sound={args.props.sound !== false}
        size={args.props.size}
        pieceSet={args.props.pieceSet}
      />
    </>
  );
}

function grabColors(
  props: ChessBoardProps,
  ctrl: BoardController
): string | undefined {
  const ix = ctrl.model.interaction();
  if (!ix.interactive || ix.pendingPromotion !== null) return undefined;
  const turn = ctrl.model.game().turn;
  if (typeof props.premoves === 'string')
    return props.premoves === 'white' ? 'w' : 'b';
  if (props.premoves !== true) return turn;
  const player = ctrl.orientation() === 'white' ? 'w' : 'b';
  return player === turn ? turn : `${turn}${player}`;
}

function boardHostStyle(
  props: ChessBoardProps,
  ctrl: BoardController,
  themeVars: Accessor<Record<string, string>>
): JSX.CSSProperties {
  const size =
    props.size === undefined
      ? { width: '100%' as const, 'aspect-ratio': 1 as const }
      : {
          width: `${ctrl.boardPx()}px`,
          height: `${ctrl.boardPx()}px`,
        };
  return {
    ...size,
    ...themeVars(),
    'border-color': 'var(--chess-border)',
    '--chess-move-ms': `${ctrl.motion().durationMs}ms`,
  };
}

function reviewKey(
  args: Pick<BoardBodyArgs, 'props' | 'ctrl'>,
  e: KeyboardEvent
) {
  if (!args.props.onBrowse || args.ctrl.model.interaction().pendingPromotion)
    return false;
  const keys: Partial<
    Record<string, Parameters<NonNullable<ChessBoardProps['onBrowse']>>[0]>
  > = {
    PageUp: 'back',
    PageDown: 'forward',
    Home: 'start',
    End: 'end',
  };
  const direction = keys[e.key];
  const turn = e.key.toLowerCase() === 'f';
  if (!turn && !direction) return false;
  e.preventDefault();
  e.stopPropagation();
  args.ctrl.cancelPress();
  if (turn && !e.repeat) args.ctrl.turn();
  else if (direction) args.props.onBrowse(direction);
  return true;
}

function boardKey(
  args: Pick<BoardBodyArgs, 'props' | 'ctrl'>,
  e: KeyboardEvent
) {
  if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
  if (reviewKey(args, e)) return;
  if (
    (e.key === 'Enter' || e.key === ' ') &&
    (e.repeat || browseSquare(args, args.ctrl.cursor()))
  ) {
    e.preventDefault();
    return;
  }
  args.ctrl.onKeyDown(e);
}

function BoardHelp(args: { id: string; props: ChessBoardProps }): JSX.Element {
  const { t } = useLingui();
  return (
    <span id={args.id} hidden>
      {t`Arrow keys move the cursor. Enter or Space selects. Escape cancels.`}
      {args.props.enableUserArrows
        ? t` Press M on two squares for an arrow or twice on one square for a circle. Hold to draw on touch screens.`
        : ''}
      {args.props.premoves
        ? t` Select a reply while waiting to queue a premove.`
        : ''}
      {args.props.onBrowse
        ? t` Swipe sideways or use Page Up, Page Down, Home and End to review moves. Press F to flip.`
        : ''}
    </span>
  );
}

/** Presentational shell for {@link ChessBoard}: host element + paint stack. */
export function ChessBoardView(args: {
  readonly props: ChessBoardProps;
  readonly ctrl: BoardController;
  readonly commandMessage?: Accessor<string> | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const helpId = createUniqueId();
  const boardTestId = () =>
    args.props.dataSet?.['testid'] ?? DEFAULT_CHESS_BOARD_TEST_ID;
  const colorScheme = useOptionalColorScheme();
  const themeVars = createMemo(() =>
    boardThemeToCssVars(args.ctrl.theme(), colorScheme?.() ?? 'dark')
  );
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      class={[
        `box border-solid ${styles['root']}`,
        { [styles['lite'] ?? '']: !args.ctrl.motion().effects },
      ]}
      data-game-surface="chess"
      style={boardHostStyle(args.props, args.ctrl, themeVars)}
      data-grab={grabColors(args.props, args.ctrl)}
      {...dataAttrs({
        component: 'ChessBoard',
        testid: boardTestId(),
        ...args.props.dataSet,
      })}
      ref={args.ctrl.setHost}
      onKeyDown={(event) => boardKey(args, event)}
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabindex={args.commandMessage === undefined ? 0 : -1}
      role="application"
      aria-describedby={helpId}
      aria-label={
        args.ctrl.orientation() === 'white'
          ? t`Chess board, white facing you`
          : t`Chess board, black facing you`
      }
    >
      <BoardHelp id={helpId} props={args.props} />
      <BoardVisuals
        commandMessage={args.commandMessage}
        props={args.props}
        ctrl={args.ctrl}
        boardTestId={boardTestId}
      />
      <BoardOverlays
        props={args.props}
        ctrl={args.ctrl}
        boardTestId={boardTestId}
      />
    </div>
  );
}
