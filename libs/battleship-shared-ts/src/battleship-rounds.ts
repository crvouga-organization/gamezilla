import {
  boardFor,
  CLASSIC,
  isCell,
  offsetCell,
  orthogonalNeighbours,
  PRESETS,
  parseBoard,
  resizedBoard,
} from './battleship-board';
import type { BattleMode } from './battleship-salvo';
import {
  formatBattleMode,
  isSalvo,
  isValidBattleMode,
  type PowerRule,
  parseSalvoCells,
  powerRuleOf,
  type TurnRule,
  turnRuleOf,
} from './battleship-salvo';
import { isNoTouch } from './battleship-spacing';

export type { BattleMode };
export const POWERS = ['row', 'column', 'pulse', 'radar'] as const;
export type Power = (typeof POWERS)[number];
export type Round = 'single' | 'salvo' | Power;
export function isPower(value: string): value is Power {
  return (
    value === 'row' ||
    value === 'column' ||
    value === 'pulse' ||
    value === 'radar'
  );
}
export function hasPowers(mode: BattleMode = 'classic'): boolean {
  return powerRuleOf(mode) !== 'off';
}
export function keepsTurn(mode: BattleMode = 'classic'): boolean {
  return turnRuleOf(mode) === 'streak';
}
export function changeMode(
  mode: BattleMode,
  choice: string
): BattleMode | null {
  const board = boardFor(mode);
  const base = mode.slice(mode.indexOf('!') + 1);
  const next = choice.startsWith('board=')
    ? parseBoard(choice.slice(6))
    : resizedBoard(board, choice);
  const changed = next ? base : changeRule(mode, choice);
  if (!changed) return null;
  const profile = next ?? board;
  const rule =
    choice === 'board=' + PRESETS.russian
      ? changeRule(mode, 'no-touch')
      : changed;
  const result = profile === CLASSIC ? String(rule) : profile.key + '!' + rule;
  return isValidBattleMode(result) ? result : null;
}
function changeRule(mode: BattleMode, choice: string) {
  const current = {
    turns: turnRuleOf(mode),
    powers: powerRuleOf(mode),
    noTouch: isNoTouch(mode),
  };
  switch (choice) {
    case 'alternate':
      return formatBattleMode({ ...current, turns: 'alternate' });
    case 'streak':
      return formatBattleMode({ ...current, turns: 'streak' });
    case 'salvo':
      return formatBattleMode({ ...current, turns: 'salvo' });
    case 'powers-off':
      return formatBattleMode({ ...current, powers: 'off' });
    case 'powers-on':
      return formatBattleMode({ ...current, powers: 'arcade' });
    case 'powers-drops':
      return formatBattleMode({ ...current, powers: 'drops' });
    case 'touching':
      return formatBattleMode({ ...current, noTouch: false });
    case 'no-touch':
      return formatBattleMode({ ...current, noTouch: true });
    default:
      return null;
  }
}
export function actionMode(action: string): BattleMode {
  const separator = action.indexOf('/');
  if (separator < 0) return 'classic';
  const tag = action.slice(0, separator);
  return tag !== 'classic' && isValidBattleMode(tag) ? tag : 'classic';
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
  targeted: ReadonlySet<string>,
  mode?: string
): readonly string[] {
  if (!boardFor(mode).contains(cell) || targeted.has(cell)) return [];
  if (round === 'single' || round === 'radar') return [cell];
  const axis = round === 'row' ? { dc: 1, dr: 0 } : { dc: 0, dr: 1 };
  const nearby =
    round === 'pulse'
      ? orthogonalNeighbours(cell)
      : [offsetCell(cell, axis, -1), offsetCell(cell, axis)];
  return [
    cell,
    ...nearby.filter(
      (at): at is string =>
        at !== null && boardFor(mode).contains(at) && !targeted.has(at)
    ),
  ];
}
export type { PowerRule, TurnRule };
export { isSalvo };
