import { t } from '@lingui/core/macro';
import type { CellGridCell } from '@product/game-board-ui-client/cell-grid-board';
import './board-room.css';

type Mode = 'classic' | 'four' | 'hill';
export type Boundary = 'top' | 'right' | 'bottom' | 'left';
type GoalDirection = 'north' | 'south' | 'east' | 'west' | 'center';

export type Square = {
  readonly id: string;
  readonly mode: Mode;
  readonly player: number | null;
  readonly recent?: string | undefined;
  readonly goal: boolean;
  readonly goalDirection?: GoalDirection | undefined;
  readonly enabled: boolean;
  readonly jump?: 'straight' | 'diagonal' | undefined;
  readonly move: 'none' | 'legal' | 'assisted';
  readonly edges: readonly Boundary[];
  readonly previewEdges: readonly Boundary[];
  readonly wall: 'h' | 'v' | undefined;
  readonly wallChoice?: string | undefined;
  readonly previewWall?: 'h' | 'v' | undefined;
  readonly proposal?: 'allowed' | 'refused';
  readonly route?: { name: string; distance: number };
};

const IDENTITIES = ['one', 'two', 'three', 'four'] as const;
const PAWN_GLYPHS = ['●', '◆', '▲', '■'] as const;

export function quoridorPlayerName(
  game: { mode: Mode },
  player: number
): string {
  if (player === 0) return t`South red circle`;
  if (player === 1)
    return game.mode === 'classic'
      ? t`North gold diamond`
      : t`West gold diamond`;
  return player === 2 ? t`North green triangle` : t`East black square`;
}

function cellLabel(
  game: { mode: Mode },
  parts: {
    readonly id: string;
    readonly name: string;
    readonly goal: boolean;
    readonly moving: boolean;
    readonly edges: readonly Boundary[];
  }
): string {
  const goalName = game.mode === 'hill' ? t`, center goal` : t`, goal edge`;
  const { id, name, goal, moving, edges } = parts;
  return `${id}: ${name}${goal ? goalName : ''}${moving ? t`, legal move` : ''}${edges.length > 0 ? t`, wall boundaries: ${edges.join(', ')}` : ''}`;
}

export function participantMark(seat: number) {
  return PAWN_GLYPHS[seat] ?? '';
}

function landmark(square: Square) {
  return square.goal && square.mode === 'hill';
}

export function squareDescription(square: Square) {
  const name =
    square.player === null
      ? landmark(square)
        ? t`Central hill`
        : t`Empty`
      : quoridorPlayerName(square, square.player);
  const base = cellLabel(square, {
    id: square.id,
    name,
    goal: square.goal,
    moving: square.move !== 'none',
    edges: square.edges,
  });
  const move = square.recent;
  const position = jumpLabel(
    square,
    move ? t`${base}, last move ${move}` : base
  );
  const choice = square.wallChoice;
  const label = choice ? t`${position}. ${choice}` : position;
  if (!square.route) return label;
  const { name: player, distance } = square.route;
  return distance === 1
    ? t`${label}, shortest route for ${player}, 1 step remaining`
    : t`${label}, shortest route for ${player}, ${distance} steps remaining`;
}

function jumpLabel(square: Square, label: string) {
  if (square.move === 'none' || !square.jump) return label;
  return square.jump === 'straight'
    ? t`${label}, straight jump`
    : t`${label}, diagonal jump`;
}

function moveGlyph(square: Square) {
  if (square.move !== 'assisted') return '';
  if (square.jump === 'diagonal') return '◇';
  return square.jump === 'straight' ? '◎' : '○';
}

function token(square: Square) {
  if (square.player !== null)
    return {
      glyph: participantMark(square.player),
      tone: 'occupied',
      identity: IDENTITIES[square.player],
    } as const;
  if (landmark(square)) return { glyph: '★', tone: 'open' } as const;
  if (square.route)
    return { glyph: String(square.route.distance), tone: 'quiet' } as const;
  return {
    glyph: moveGlyph(square),
    tone: 'open',
  } as const;
}

function emphasis(square: Square) {
  if (square.proposal)
    return square.proposal === 'refused' ? 'refused' : 'none';
  if (square.recent) return 'recent';
  return square.move === 'assisted' ? 'preview' : 'none';
}

export function renderSquare(square: Square): CellGridCell {
  return {
    ...token(square),
    id: square.id,
    goal: square.goal,
    goalDirection: square.goal
      ? (square.goalDirection ??
        (square.mode === 'hill' ? 'center' : undefined))
      : undefined,
    enabled: square.enabled,
    outlined: false,
    label: squareDescription(square),
    emphasis: emphasis(square),
    edges: square.edges,
    previewEdges: square.previewEdges,
    wall: square.wall,
    previewWall: square.previewWall,
  };
}

export function createSquareRenderer() {
  const rendered = new WeakMap<Square, CellGridCell>();
  return (square: Square) => {
    const existing = rendered.get(square);
    if (existing) return existing;
    const cell = renderSquare(square);
    rendered.set(square, cell);
    return cell;
  };
}
