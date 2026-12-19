import type { BoardTheme } from '@pkgs/chess-board-core-shared-ts/types';
import {
  boardThemePreset,
  isBoardThemeId,
  isPieceSetId,
  type PieceSetId,
} from '@pkgs/chess-board-root-shared-ts/board-theme';
import type { ChessBoardProps } from '@pkgs/chess-board-root-shared-ts/chess-board-types';
import type { Accessor } from 'solid-js';

export const FAST_SLIDE_MS = 80;

export type CoordinatePlacement = NonNullable<
  ChessBoardProps['coordinatePlacement']
>;

export type ChessBoardLook = {
  readonly coordinates: Accessor<boolean>;
  readonly lastMove: Accessor<boolean>;
  readonly legalMoves: Accessor<boolean>;
  readonly autoQueen: Accessor<boolean>;
  readonly animation: Accessor<string>;
  readonly premoves?: Accessor<boolean> | undefined;
  readonly boardTheme?: Accessor<string> | undefined;
  readonly pieceSet?: Accessor<string> | undefined;
  readonly coordinatePlacement?: Accessor<string> | undefined;
};

export type ChessStaging = {
  readonly animated: boolean;
  readonly moveMs: number | null | undefined;
};

export type ChessSlide = {
  readonly animations: boolean;
  readonly durationMs: number | undefined;
};

export function chessSlide(speed: string, staged: ChessStaging): ChessSlide {
  if (speed === 'off') return { animations: false, durationMs: undefined };
  const own = staged.moveMs ?? undefined;
  if (speed === 'fast')
    return {
      animations: staged.animated,
      durationMs: Math.min(own ?? FAST_SLIDE_MS, FAST_SLIDE_MS),
    };
  return { animations: staged.animated, durationMs: own };
}

function resolveCoordinatePlacement(
  value: string | undefined
): CoordinatePlacement {
  if (value === 'outside-start' || value === 'outside-end') return value;
  return 'inside';
}

function resolveTheme(
  value: string | undefined
): Partial<BoardTheme> | undefined {
  if (value === undefined || !isBoardThemeId(value)) return undefined;
  return boardThemePreset(value);
}

function resolvePieceSet(value: string | undefined): PieceSetId {
  return value !== undefined && isPieceSetId(value) ? value : 'carved';
}

export type ChessBoardLookProps = {
  readonly showCoordinates: boolean;
  readonly coordinatePlacement: CoordinatePlacement;
  readonly highlightLastMove: boolean;
  readonly highlightLegalMoves: boolean;
  readonly autoPromoteQueen: boolean;
  readonly premoves: boolean;
  readonly theme: Partial<BoardTheme> | undefined;
  readonly pieceSet: PieceSetId;
  readonly animations: boolean;
  readonly animationDurationMs: number | undefined;
};

export function chessBoardLookProps(
  look: ChessBoardLook,
  staged: ChessStaging
): ChessBoardLookProps {
  const slide = chessSlide(look.animation(), staged);
  return {
    showCoordinates: look.coordinates(),
    coordinatePlacement: resolveCoordinatePlacement(
      look.coordinatePlacement?.()
    ),
    highlightLastMove: look.lastMove(),
    highlightLegalMoves: look.legalMoves(),
    autoPromoteQueen: look.autoQueen(),
    premoves: look.premoves?.() ?? true,
    theme: resolveTheme(look.boardTheme?.()),
    pieceSet: resolvePieceSet(look.pieceSet?.()),
    animations: slide.animations,
    animationDurationMs: slide.durationMs,
  };
}

export type ChessActivity =
  | 'study'
  | 'practice'
  | 'solve'
  | 'review'
  | 'match'
  | 'lesson';

export function guidancePolicy(
  activity: ChessActivity,
  viewport: 'mobile' | 'compact' | 'wide'
) {
  if (activity === 'solve')
    return {
      enabled: viewport !== 'mobile',
      placement: 'after',
      detail: viewport === 'wide' ? 'full' : 'keyboard',
    } as const;
  if (activity === 'lesson')
    return { enabled: true, placement: 'after', detail: 'keyboard' } as const;
  return {
    enabled: activity === 'match' ? true : undefined,
    placement: undefined,
    detail: undefined,
  } as const;
}
