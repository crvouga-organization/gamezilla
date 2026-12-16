import { t } from '@lingui/core/macro';
import type { CellGridCell } from '@pkgs/game-board-ui-client-ts/cell-grid-board';

type Mode = 'classic' | 'hill';
export type Boundary = 'top' | 'right' | 'bottom' | 'left';

export type Square = {
  readonly id: string;
  readonly mode: Mode;
  readonly player: number | null;
  readonly goal: boolean;
  readonly enabled: boolean;
  readonly move: 'none' | 'legal' | 'assisted';
  readonly edges: readonly Boundary[];
  readonly previewEdges: readonly Boundary[];
  readonly wall: 'h' | 'v' | undefined;
  readonly previewWall?: 'h' | 'v' | undefined;
  readonly proposal?: 'allowed' | 'refused';
  readonly suggested?: 'pawn' | 'wall' | undefined;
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

function suggestionSuffix(square: Square): string {
  if (square.suggested === 'pawn') return t`, suggested move`;
  if (square.suggested === 'wall' && square.previewWall !== undefined)
    return t`, suggested wall`;
  return '';
}

export function squareDescription(square: Square) {
  const name =
    square.player === null
      ? landmark(square)
        ? t`Central hill`
        : t`Empty`
      : quoridorPlayerName(square, square.player);
  const label = cellLabel(square, {
    id: square.id,
    name,
    goal: square.goal,
    moving: square.move !== 'none',
    edges: square.edges,
  });
  const suffix = suggestionSuffix(square);
  if (!square.route) return `${label}${suffix}`;
  const { name: player, distance } = square.route;
  return `${t`${label}, shortest route for ${player}, ${distance} steps remaining`}${suffix}`;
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
    glyph: square.move === 'assisted' ? '○' : '',
    tone: 'open',
  } as const;
}

function emphasis(square: Square) {
  if (square.proposal === 'refused') return 'refused';
  if (square.suggested !== undefined) return 'pending';
  if (square.proposal) return 'none';
  return square.move === 'assisted' ? 'preview' : 'none';
}

export function renderSquare(square: Square): CellGridCell {
  return {
    ...token(square),
    id: square.id,
    goal: square.goal,
    enabled: square.enabled,
    outlined: square.suggested === 'pawn',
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
