import { CELLS, isCell, SHIP_IDS } from './battleship-board';

export type TurnRule = 'alternate' | 'streak' | 'salvo';

export function isSalvo(mode = 'classic'): boolean {
  return mode === 'salvo' || mode === 'salvo-arcade';
}

export function turnRuleOf(mode = 'classic'): TurnRule {
  if (isSalvo(mode)) return 'salvo';
  return mode === 'streak' || mode === 'combo' ? 'streak' : 'alternate';
}

export function salvoProposal(cells: readonly string[]): string {
  if (cells.length === 1 && cells[0] !== undefined) return cells[0];
  return `salvo/${cells.join('+')}`;
}

export function parseSalvoCells(body: string): readonly string[] | null {
  const cells = body.split('+');
  if (
    cells.length === 0 ||
    !cells.every(isCell) ||
    new Set(cells).size !== cells.length
  )
    return null;
  return cells;
}

type SalvoBattleState = {
  readonly mode?: string;
  readonly turn: 'white' | 'black';
  readonly winner: 'white' | 'black' | null;
  readonly shots: Readonly<
    Record<'white' | 'black', readonly { readonly ship?: string }[]>
  >;
};

export function salvoShotCount(battle: SalvoBattleState): number {
  if (battle.winner !== null) return 0;
  if (!isSalvo(battle.mode)) return 1;
  const rival = battle.turn === 'white' ? 'black' : 'white';
  const ownSunk = battle.shots[rival].filter(
    (shot) => shot.ship !== undefined
  ).length;
  const ownAfloat = Math.max(1, SHIP_IDS.length - ownSunk);
  const open = CELLS.length - battle.shots[battle.turn].length;
  return Math.min(ownAfloat, open);
}
