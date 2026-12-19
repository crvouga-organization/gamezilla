import { isCell, offsetCell, orthogonalNeighbours } from './battleship-board';
import {
  isSalvo,
  parseSalvoCells,
  type TurnRule,
  turnRuleOf,
} from './battleship-salvo';

export type BattleMode =
  | 'classic'
  | 'streak'
  | 'arcade'
  | 'combo'
  | 'salvo'
  | 'salvo-arcade';
export const POWERS = ['row', 'column', 'pulse'] as const;
export type Power = (typeof POWERS)[number];
export type Round = 'single' | 'salvo' | Power;
export function isPower(value: string): value is Power {
  return value === 'row' || value === 'column' || value === 'pulse';
}
export function hasPowers(mode: BattleMode = 'classic'): boolean {
  return mode === 'arcade' || mode === 'combo' || mode === 'salvo-arcade';
}
export function keepsTurn(mode: BattleMode = 'classic'): boolean {
  return mode === 'streak' || mode === 'combo';
}
function modeFor(turns: TurnRule, powers: boolean): BattleMode {
  if (turns === 'salvo') return powers ? 'salvo-arcade' : 'salvo';
  if (turns === 'streak') return powers ? 'combo' : 'streak';
  return powers ? 'arcade' : 'classic';
}
export function changeMode(
  mode: BattleMode,
  choice: string
): BattleMode | null {
  switch (choice) {
    case 'alternate':
      return modeFor('alternate', hasPowers(mode));
    case 'streak':
      return modeFor('streak', hasPowers(mode));
    case 'salvo':
      return modeFor('salvo', hasPowers(mode));
    case 'powers-off':
      return modeFor(turnRuleOf(mode), false);
    case 'powers-on':
      return modeFor(turnRuleOf(mode), true);
    default:
      return null;
  }
}
export function actionMode(action: string): BattleMode {
  const tag = action.split('/', 1)[0];
  return tag === 'streak' ||
    tag === 'combo' ||
    tag === 'arcade' ||
    tag === 'salvo' ||
    tag === 'salvo-arcade'
    ? tag
    : 'classic';
}
export function roundProposal(round: Round, cell: string): string {
  return round === 'single' ? cell : `${round}/${cell}`;
}
export type ParsedProposal =
  | { readonly round: 'single' | Power; readonly cell: string }
  | {
      readonly round: 'salvo';
      readonly cell: string;
      readonly cells: readonly string[];
    };
function parseCompoundProposal(
  round: string,
  body: string
): ParsedProposal | null {
  if (round === 'salvo') {
    const cells = parseSalvoCells(body);
    const first = cells?.[0];
    return cells && first !== undefined
      ? { round: 'salvo', cell: first, cells }
      : null;
  }
  return isPower(round) && isCell(body) ? { round, cell: body } : null;
}
export function parseProposal(proposal: string): ParsedProposal | null {
  if (isCell(proposal)) return { round: 'single', cell: proposal };
  const [round, body, ...extra] = proposal.split('/');
  if (!round || !body || extra.length) return null;
  return parseCompoundProposal(round, body);
}
export function roundCells(
  round: Exclude<Round, 'salvo'>,
  cell: string,
  targeted: ReadonlySet<string>
): readonly string[] {
  if (!isCell(cell) || targeted.has(cell)) return [];
  if (round === 'single') return [cell];
  const axis = round === 'row' ? { dc: 1, dr: 0 } : { dc: 0, dr: 1 };
  const nearby =
    round === 'pulse'
      ? orthogonalNeighbours(cell)
      : [offsetCell(cell, axis, -1), offsetCell(cell, axis)];
  return [
    cell,
    ...nearby.filter((at): at is string => at !== null && !targeted.has(at)),
  ];
}
export type { TurnRule };
export { isSalvo };
