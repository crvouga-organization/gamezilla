import { useOptionalFramePort, useTimers } from '@platform/clock-client/solid';
import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import { getLayoutMode } from '@platform/ui-client/layout-props';
import { useStageReady } from '@platform/ui-client/screen-slot';
import { useOptionalBreakpoint } from '@platform/ui-client/theme-context';
import { CSS_VAR_COLORS } from '@platform/ui-shared/css-vars';
import { isWaitingForTurn } from '@product/chess-board-core-shared/position';
import type {
  CellHighlight,
  Square,
} from '@product/chess-board-core-shared/types';
import type { ChessBoardProps } from '@product/chess-board-shared/chess-board-types';
import { useGameCuePort } from '@product/turn-game-client/game-cue-port';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, merge, Show, untrack } from 'solid-js';
import { createBoardController } from '../chess-board-controller';
import { OptionalChessBoardFrame } from '../chess-board-frame/index';
import { ChessBoardView } from '../chess-board-view/index';
import { MatchCommands } from './commands';
import { ChessBoardGuidance } from './guidance';
import { ChessBoardLayout } from './layout';
import {
  type ChessActivity,
  type ChessBoardLook,
  chessBoardLookProps,
  guidancePolicy,
} from './position-policy';
import {
  type PuzzleGuidance,
  puzzleBoardArrows,
  puzzleBoardFeedback,
  type Recommendation,
} from './puzzle-policy';

type BoardInput = ChessBoardProps & {
  readonly matchInput?: boolean | undefined;
};

function useChessBoard(input: BoardInput) {
  const [turned, setTurned] = createSteadySignal(
    () => input.onBrowse !== undefined,
    () => false
  );
  const props = merge(input, {
    get orientation() {
      const original = input.orientation ?? 'white';
      if (!turned()) return original;
      return original === 'white' ? ('black' as const) : ('white' as const);
    },
  });
  const timers = useTimers();
  const frame = useOptionalFramePort();
  const ctrl = createBoardController({
    props,
    timers,
    frame,
    cues: useGameCuePort(),
    turn: () => setTurned((v) => !v),
  });
  const onSelection = createMemo(() => props.onSelectionChange);
  createSteadyEffect(
    () => (onSelection() ? ctrl.model.interaction().selected : null),
    (square) => untrack(onSelection)?.(square)
  );
  return { props, ctrl };
}

/**
 * Solid chess board. Owns the rules (chess.js via `ChessGame`) so a parent
 * only passes a FEN and listens for moves; see {@link ChessBoardProps}.
 *
 * Rendering is compositor-first: pieces are HTML boxes placed by
 * `transform`, slides are Web Animations on `transform`, and a drag writes
 * one style per pointer event with no framework work.
 */
export function ChessBoard(input: BoardInput): JSX.Element {
  const [message, announce] = createSignal('');
  const { props, ctrl } = useChessBoard(input);
  const boardPainted = useStageReady('after-controls');
  return (
    <ChessBoardLayout
      fitSquare={props.fitSquare}
      guidancePlacement={props.guidancePlacement}
      guidance={
        <Show when={props.showGuidance && boardPainted()}>
          <Show when={props.matchInput !== undefined}>
            <MatchCommands
              ctrl={ctrl}
              canMove={props.matchInput === true}
              fen={props.fen}
              lastMove={props.lastMove}
              announce={announce}
            />
          </Show>
          <ChessBoardGuidance props={props} ctrl={ctrl} />
        </Show>
      }
    >
      <OptionalChessBoardFrame
        orientation={props.orientation}
        placement={
          props.showCoordinates ? props.coordinatePlacement : undefined
        }
      >
        <ChessBoardView
          props={props}
          ctrl={ctrl}
          commandMessage={
            props.showGuidance && props.matchInput !== undefined
              ? message
              : undefined
          }
        />
      </OptionalChessBoardFrame>
    </ChessBoardLayout>
  );
}

const studyBrushes = {
  green: { arrow: 'primary', ring: CSS_VAR_COLORS.success },
  red: { arrow: 'danger', ring: CSS_VAR_COLORS.destructive },
  blue: { arrow: 'secondary', ring: CSS_VAR_COLORS.info },
  yellow: { arrow: 'alt', ring: CSS_VAR_COLORS.reward },
};

export type StudyMark = {
  readonly from: Square;
  readonly to: Square | null;
  readonly color: keyof typeof studyBrushes;
};

const brushColors = {
  primary: 'green',
  danger: 'red',
  secondary: 'blue',
  alt: 'yellow',
} as const;

type Position = Pick<
  ChessBoardProps,
  'onBrowse' | 'onSelectionChange' | 'lastMove' | 'arrival'
> & {
  testId: string;
  fen: string;
  fenSyncKey: number;
  orientation: NonNullable<ChessBoardProps['orientation']>;
  preferences: ChessBoardLook;
} & (
    | {
        activity: 'match' | 'lesson';
        player?: 'white' | 'black' | undefined;
        guide?: { from: Square; to: Square } | null | undefined;
        interactive: boolean;
        onMove: NonNullable<ChessBoardProps['onMove']>;
        silent: boolean;
      }
    | {
        activity: 'study' | 'practice';
        variantStudy?: boolean | undefined;
        candidates: readonly { from: Square; to: Square }[];
        markings?: readonly StudyMark[] | undefined;
        onMark?: ((mark: StudyMark) => void) | undefined;
        interactive: boolean;
        onMove: NonNullable<ChessBoardProps['onMove']>;
      }
    | {
        activity: 'solve';
        marks: PuzzleGuidance;
        suggestions: readonly Recommendation[];
        interactive: boolean;
        onMove: NonNullable<ChessBoardProps['onMove']>;
        progression: 'turn' | 'step' | 'jump';
        replyWindowMs?: number | undefined;
      }
    | {
        activity: 'review';
        interactive?: never;
        onMove?: never;
        progression: 'turn' | 'step' | 'jump';
      }
  );

function annotations(position: Position) {
  switch (position.activity) {
    case 'solve':
      return puzzleBoardArrows({
        solution: position.marks.solution,
        suggestions: position.suggestions,
      });
    case 'practice':
      return position.candidates.map(({ from, to }) => ({ from, to }));
    case 'study': {
      const arrows = (position.markings ?? []).flatMap(({ from, to, color }) =>
        to ? [{ from, to, color: studyBrushes[color].arrow }] : []
      );
      const candidates = position.candidates.filter(
        ({ from, to }) => !arrows.some((a) => a.from === from && a.to === to)
      );
      return [...candidates, ...arrows];
    }
    case 'match':
    case 'lesson':
      return position.guide
        ? [{ from: position.guide.from, to: position.guide.to }]
        : undefined;
    case 'review':
      return undefined;
  }
}

function annotationPermission(activity: ChessActivity) {
  if (activity === 'practice') return false;
  if (activity === 'study' || activity === 'match' || activity === 'review')
    return true;
  return undefined;
}

function premoveSeat(props: Position, enabled: boolean) {
  return props.activity === 'match' && !props.onBrowse && enabled
    ? props.player
    : undefined;
}

function acceptsInput(props: Position, player: ReturnType<typeof premoveSeat>) {
  if (props.interactive) return true;
  return player !== undefined && isWaitingForTurn(props.fen, player);
}

function studyHighlights(position: Position) {
  if (position.activity !== 'study' || !position.markings) return;
  const highlights: Partial<Record<Square, CellHighlight>> = {};
  for (const { from, to, color } of position.markings) {
    if (to === null)
      highlights[from] = { color: studyBrushes[color].ring, ring: true };
  }
  return highlights;
}

function studyGesture(position: Position): ChessBoardProps['onUserMark'] {
  if (position.activity !== 'study' || !position.onMark) return;
  const forward = position.onMark;
  return (from, to, brush) =>
    forward({ from, to: from === to ? null : to, color: brushColors[brush] });
}

function usePositionGuidance(props: Position) {
  const breakpoint = useOptionalBreakpoint();
  return createMemo(() => {
    const screen = props.activity === 'solve' ? breakpoint?.() : undefined;
    return guidancePolicy(
      props.activity,
      screen === undefined || screen === 'mobile'
        ? 'mobile'
        : getLayoutMode(screen)
    );
  });
}

/** A synchronized chess position with explicit ownership of input, study annotations and replay. */
export function ChessPosition(props: Position): JSX.Element {
  const onUserMark = createMemo(() => studyGesture(props));
  const guidance = usePositionGuidance(props);
  const settings = createMemo(() =>
    chessBoardLookProps(props.preferences, {
      animated: !('progression' in props) || props.progression !== 'jump',
      moveMs:
        props.activity === 'solve' && props.progression === 'turn'
          ? props.replyWindowMs
          : null,
    })
  );
  const seat = () => premoveSeat(props, settings().premoves);
  const match = () => props.activity === 'match' || props.activity === 'lesson';
  const puzzle = () =>
    props.activity === 'solve' || props.activity === 'review';
  return (
    <ChessBoard
      fen={props.fen}
      fenSyncKey={props.fenSyncKey}
      variantStudy={'variantStudy' in props && props.variantStudy}
      orientation={props.orientation}
      interactive={acceptsInput(props, seat())}
      matchInput={props.activity === 'match' ? props.interactive : undefined}
      onBrowse={props.onBrowse}
      onMove={props.onMove}
      onSelectionChange={props.onSelectionChange}
      lastMove={props.lastMove}
      arrows={annotations(props)}
      cellHighlights={studyHighlights(props)}
      cellFeedback={
        props.activity === 'solve'
          ? puzzleBoardFeedback(props.marks)
          : undefined
      }
      enableUserArrows={annotationPermission(props.activity)}
      onUserMark={onUserMark()}
      arrival={props.arrival}
      sound={'silent' in props && props.silent ? false : undefined}
      endSound={puzzle() ? undefined : false}
      premoves={seat()}
      autoPromoteQueen={match() && settings().autoPromoteQueen}
      showCoordinates={settings().showCoordinates}
      coordinatePlacement={settings().coordinatePlacement}
      highlightLastMove={settings().highlightLastMove}
      highlightLegalMoves={settings().highlightLegalMoves}
      theme={settings().theme}
      pieceSet={settings().pieceSet}
      animations={settings().animations}
      animationDurationMs={settings().animationDurationMs}
      showGuidance={guidance().enabled}
      guidancePlacement={guidance().placement}
      guidanceDetail={guidance().detail}
      fitSquare={props.activity === 'review'}
      dataSet={{ testid: props.testId }}
    />
  );
}

/** Replays positions in a fixed benchmark viewport without emitting sound or handling moves. */
export function ChessSample(props: { fen: string | undefined }): JSX.Element {
  return (
    <ChessBoard size={160} fen={props.fen} interactive={false} sound={false} />
  );
}
