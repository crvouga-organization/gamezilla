import { boardFor, PRESETS, parseBoard } from './battleship-board';
import { isCell } from './battleship-grid';

export type TurnRule = 'alternate' | 'streak' | 'salvo';
export type PowerRule = 'off' | 'arcade' | 'drops';

export type ModeFeatures = {
  readonly turns: TurnRule;
  readonly powers: PowerRule;
  readonly noTouch: boolean;
};

const MODES = [
  'classic',
  'streak',
  'arcade',
  'combo',
  'salvo',
  'salvo-arcade',
  'drops',
  'streak-drops',
  'salvo-drops',
  'notouch',
  'streak-notouch',
  'arcade-notouch',
  'combo-notouch',
  'salvo-notouch',
  'salvo-arcade-notouch',
  'drops-notouch',
  'streak-drops-notouch',
  'salvo-drops-notouch',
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
  return base === 'salvo' || base === 'salvo-arcade' || base === 'salvo-drops';
}

export function turnRuleOf(mode = 'classic'): TurnRule {
  const base = modeBase(mode);
  if (base === 'salvo' || base === 'salvo-arcade' || base === 'salvo-drops')
    return 'salvo';
  return base === 'streak' || base === 'combo' || base === 'streak-drops'
    ? 'streak'
    : 'alternate';
}

export function powerRuleOf(mode = 'classic'): PowerRule {
  const base = modeBase(mode);
  if (base === 'drops' || base === 'streak-drops' || base === 'salvo-drops')
    return 'drops';
  return base === 'arcade' || base === 'combo' || base === 'salvo-arcade'
    ? 'arcade'
    : 'off';
}

export function hasDrops(mode = 'classic'): boolean {
  return powerRuleOf(mode) === 'drops';
}

const MODE_BY_FEATURES = {
  alternate: { off: 'classic', arcade: 'arcade', drops: 'drops' },
  streak: { off: 'streak', arcade: 'combo', drops: 'streak-drops' },
  salvo: { off: 'salvo', arcade: 'salvo-arcade', drops: 'salvo-drops' },
} as const satisfies Record<TurnRule, Readonly<Record<PowerRule, BaseMode>>>;

export function formatBattleMode(features: ModeFeatures): BattleMode {
  const base = MODE_BY_FEATURES[features.turns][features.powers];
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
