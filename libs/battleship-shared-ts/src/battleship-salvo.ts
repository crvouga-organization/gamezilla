import { boardFor, isCell, PRESETS, parseBoard } from './battleship-board';

export type TurnRule = 'alternate' | 'streak' | 'salvo';

export type ModeFeatures = {
  readonly turns: TurnRule;
  readonly powers: boolean;
  readonly noTouch: boolean;
};

const MODES = [
  'classic',
  'streak',
  'arcade',
  'combo',
  'salvo',
  'salvo-arcade',
  'notouch',
  'streak-notouch',
  'arcade-notouch',
  'combo-notouch',
  'salvo-notouch',
  'salvo-arcade-notouch',
] as const;
type BaseMode = (typeof MODES)[number];
export type BattleMode = BaseMode | `${string}!${BaseMode}`;
const VALID_MODES = new Set<string>(MODES);
export function isValidBattleMode(mode: string): mode is BattleMode {
  if (!mode.includes('!')) return VALID_MODES.has(mode);
  const [key, base, ...extra] = mode.split('!');
  return (
    !!key &&
    key !== PRESETS.classic &&
    !!base &&
    !extra.length &&
    VALID_MODES.has(base) &&
    parseBoard(key) !== null
  );
}

export function modeBase(mode = 'classic'): string {
  mode = mode.slice(mode.indexOf('!') + 1);
  if (mode === 'notouch') return 'classic';
  return mode.endsWith('-notouch') ? mode.slice(0, -'-notouch'.length) : mode;
}

export function isSalvo(mode = 'classic'): boolean {
  const base = modeBase(mode);
  return base === 'salvo' || base === 'salvo-arcade';
}

export function turnRuleOf(mode = 'classic'): TurnRule {
  const base = modeBase(mode);
  if (base === 'salvo' || base === 'salvo-arcade') return 'salvo';
  return base === 'streak' || base === 'combo' ? 'streak' : 'alternate';
}

export function formatBattleMode(features: ModeFeatures): BattleMode {
  const base =
    features.turns === 'salvo'
      ? features.powers
        ? 'salvo-arcade'
        : 'salvo'
      : features.turns === 'streak'
        ? features.powers
          ? 'combo'
          : 'streak'
        : features.powers
          ? 'arcade'
          : 'classic';
  if (!features.noTouch) return base;
  return base === 'classic' ? 'notouch' : `${base}-notouch`;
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

export function salvoShotCount(
  battle: SalvoBattleState,
  openCellCount?: number
): number {
  if (battle.winner !== null) return 0;
  if (!isSalvo(battle.mode)) return 1;
  const rival = battle.turn === 'white' ? 'black' : 'white';
  const ownSunk = battle.shots[rival].filter(
    (shot) => shot.ship !== undefined
  ).length;
  const ownAfloat = Math.max(1, boardFor(battle.mode).ships.length - ownSunk);
  const open =
    openCellCount ??
    boardFor(battle.mode).cells.length - battle.shots[battle.turn].length;
  return Math.min(ownAfloat, open);
}
