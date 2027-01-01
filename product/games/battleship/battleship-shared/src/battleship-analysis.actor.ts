import { companionSearch } from '@product/game-analysis-shared/companion-search';
import { hintSalvo, shotDensity } from './battleship-bot-density';
import { isCell } from './battleship-grid';
import { shotIntel } from './battleship-intel';
import { readBattleshipPosition } from './battleship-position';
import { salvoShotCount } from './battleship-salvo';

type Analysis =
  | {
      kind: 'shots';
      cells: readonly string[];
      scores: readonly [string, number][];
    }
  | { kind: 'density'; scores: readonly [string, number][] };

function validCell(cell: unknown): cell is string {
  return typeof cell === 'string' && isCell(cell);
}

function validScore(pair: unknown) {
  return (
    Array.isArray(pair) &&
    pair.length === 2 &&
    validCell(pair[0]) &&
    typeof pair[1] === 'number' &&
    Number.isFinite(pair[1]) &&
    pair[1] > 0
  );
}

function validScores(scores: unknown): scores is [string, number][] {
  return Array.isArray(scores) && scores.every(validScore);
}

function valid(value: unknown): value is Analysis {
  if (!value || typeof value !== 'object' || !('kind' in value)) return false;
  if (!('scores' in value) || !validScores(value.scores)) return false;
  return (
    value.kind === 'density' ||
    (value.kind === 'shots' &&
      'cells' in value &&
      Array.isArray(value.cells) &&
      value.cells.every(validCell))
  );
}

export function analyzeBattle(position: string, mode: string): Analysis {
  const battle = readBattleshipPosition(position);
  if (!battle || battle.winner) return { kind: 'shots', cells: [], scores: [] };
  const intel = shotIntel(battle);
  if (mode !== 'hint')
    return { kind: 'density', scores: [...shotDensity(intel)] };
  const count = salvoShotCount(battle, intel.legal.length);
  return { kind: 'shots', ...hintSalvo(intel, count) };
}

export const battleshipSearch = companionSearch({
  name: 'battleship-analysis',
  valid,
  evaluate: analyzeBattle,
});

export default battleshipSearch.entry;
