import type { Square } from '@pkgs/chess-board-core-shared-ts/types';
import type { ChessBoardProps } from '@pkgs/chess-board-root-shared-ts/chess-board-types';
import { useOptionalFramePort, useTimers } from '@pkgs/clock-client-ts/solid';
import { useGameCuePort } from '@pkgs/turn-game-client-ts/game-cue-port';
import { getLayoutMode } from '@pkgs/ui-root-client-ts/layout-props';
import { useOptionalBreakpoint } from '@pkgs/ui-root-client-ts/theme-context';
import type { JSX } from '@solidjs/web';
import {
  createEffect,
  createMemo,
  createSignal,
  merge,
  Show,
  untrack,
} from 'solid-js';
import { createBoardController } from '../chess-board-controller';
import { ChessBoardFrame } from '../chess-board-frame/index';
import { ChessBoardView } from '../chess-board-view/index';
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

/**
 * Solid chess board. Owns the rules (chess.js via `ChessGame`) so a parent
 * only passes a FEN and listens for moves; see {@link ChessBoardProps}.
 *
 * Rendering is compositor-first: pieces are HTML boxes placed by
 * `transform`, slides are Web Animations on `transform`, and a drag writes
 * one style per pointer event with no framework work.
 */
export function ChessBoard(input: ChessBoardProps): JSX.Element {
  const [turned, setTurned] = createSignal(false);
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
  createEffect(
    () => (props.onSelectionChange ? ctrl.model.interaction().selected : null),
    (square) => untrack(() => props.onSelectionChange)?.(square)
  );
  const board = () => <ChessBoardView props={props} ctrl={ctrl} />;
  return (
    <ChessBoardLayout
      fitSquare={props.fitSquare}
      guidancePlacement={props.guidancePlacement}
      guidance={
        <Show when={props.showGuidance}>
          <ChessBoardGuidance props={props} ctrl={ctrl} />
        </Show>
      }
    >
      <Show
        when={
          props.showCoordinates &&
          props.coordinatePlacement?.startsWith('outside-')
        }
        fallback={board()}
      >
        <ChessBoardFrame
          orientation={props.orientation}
          ranks={props.coordinatePlacement === 'outside-end' ? 'end' : 'start'}
        >
          {board()}
        </ChessBoardFrame>
      </Show>
    </ChessBoardLayout>
  );
}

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
    case 'study':
      return position.candidates.map(({ from, to }) => ({ from, to }));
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

function positionGuidance(
  activity: ChessActivity,
  screen:
    | ReturnType<NonNullable<ReturnType<typeof useOptionalBreakpoint>>>
    | undefined
) {
  return guidancePolicy(
    activity,
    screen === undefined || screen === 'mobile'
      ? 'mobile'
      : getLayoutMode(screen)
  );
}

function premoveSeat(props: Position, enabled: boolean) {
  return props.activity === 'match' && !props.onBrowse && enabled
    ? props.player
    : undefined;
}

function acceptsInput(props: Position, player: ReturnType<typeof premoveSeat>) {
  if (props.interactive) return true;
  return (
    player !== undefined &&
    props.fen.split(' ')[1] === (player === 'white' ? 'b' : 'w')
  );
}

/** A synchronized chess position with explicit ownership of input, study annotations and replay. */
export function ChessPosition(props: Position): JSX.Element {
  const breakpoint = useOptionalBreakpoint();
  const guidance = createMemo(() =>
    positionGuidance(
      props.activity,
      props.activity === 'solve' ? breakpoint?.() : undefined
    )
  );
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
      variantStudy={props.activity === 'study' && props.variantStudy}
      orientation={props.orientation}
      interactive={acceptsInput(props, seat())}
      onBrowse={props.onBrowse}
      onMove={props.onMove}
      onSelectionChange={props.onSelectionChange}
      lastMove={props.lastMove}
      arrows={annotations(props)}
      cellFeedback={
        props.activity === 'solve'
          ? puzzleBoardFeedback(props.marks)
          : undefined
      }
      enableUserArrows={annotationPermission(props.activity)}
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
