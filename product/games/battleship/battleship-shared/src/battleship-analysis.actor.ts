import { companionSearch } from '@product/game-analysis-shared/companion-search';
import { hintSalvo, shotDensity } from './battleship-bot-density';
import { shotIntel } from './battleship-intel';
import { readBattleshipPosition } from './battleship-position';
import { salvoShotCount } from './battleship-salvo';

type Analysis =
  | { kind: 'shots'; cells: readonly string[]; scores: readonly [string, number][] }
  | { kind: 'density'; scores: readonly [string, number][] };

function valid(value: unknown): value is Analysis {
  if (!value || typeof value !== 'object' || !('kind' in value)) return false;
  const known = value.kind === 'density' ||
    (value.kind === 'shots' &&
      'cells' in value &&
      Array.isArray(value.cells) &&
      value.cells.every((cell: unknown) => typeof cell === 'string')
    );
  return (
    known &&
    'scores' in value &&
    Array.isArray(value.scores) &&
    value.scores.every(
      (pair: unknown) =>
        Array.isArray(pair) &&
        pair.length === 2 &&
        typeof pair[0] === 'string' &&
        Number.isFinite(pair[1])
    )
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
