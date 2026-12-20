import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  ALL_CELLS,
  ALL_IDS,
  boardFor,
  cellLabel,
  isCell,
  isShipId,
  type ShipId,
} from './battleship-board';
import {
  actionMode,
  type BattleMode,
  isPower,
  type Power,
  type Round,
} from './battleship-rounds';
import { isNoTouch, radarArea } from './battleship-spacing';

export type BattleshipSide = 'white' | 'black';

export const BATTLESHIP_PREFIX = 'bs:1:';
export const BATTLESHIP_REASON = 'fleet sunk';

export type ShotOutcome = 'miss' | 'hit' | 'sunk';
export type Shot = {
  readonly cell: string;
  readonly outcome: ShotOutcome;
  readonly ship?: ShipId;
  readonly cells?: readonly string[];
  readonly roundSize?: number;
  readonly contacts?: number;
};

const SHOTS = new Map<string, Shot>(
  ALL_CELLS.flatMap((cell) => {
    const shots: Shot[] = [
      { cell, outcome: 'miss' },
      { cell, outcome: 'hit' },
      ...ALL_IDS.map((ship): Shot => ({ cell, outcome: 'sunk', ship })),
    ];
    return shots.map((shot): [string, Shot] => [
      shotAction(shot),
      Object.freeze(shot),
    ]);
  })
);

export type BattleshipPosition = {
  readonly mode?: BattleMode;
  readonly lastMover?: BattleshipSide;
  readonly spent?: Readonly<Record<BattleshipSide, readonly Power[]>>;
  readonly actions: readonly string[];
  readonly shots: Readonly<Record<BattleshipSide, readonly Shot[]>>;
  readonly turn: BattleshipSide;
  readonly winner: BattleshipSide | null;
};

export function otherSide(side: BattleshipSide): BattleshipSide {
  return side === 'white' ? 'black' : 'white';
}

export function parseShotAction(action: string): Shot | null {
  const [cell, outcome, ship, list, extra] = action.split(':', 5);
  if (list === undefined) return SHOTS.get(action) ?? null;
  if (
    extra !== undefined ||
    cell === undefined ||
    !isCell(cell) ||
    outcome !== 'sunk' ||
    ship === undefined ||
    !isShipId(ship)
  )
    return null;
  const cells = list.split('+');
  return cells.every(isCell)
    ? Object.freeze({ cell, outcome, ship, cells: Object.freeze(cells) })
    : null;
}

export function shotAction(shot: Shot): string {
  if (shot.outcome !== 'sunk') return `${shot.cell}:${shot.outcome}`;
  const sink = `${shot.cell}:sunk:${shot.ship}`;
  return shot.cells === undefined ? sink : `${sink}:${shot.cells.join('+')}`;
}

export function shotLabel(shot: Shot): string {
  return `${cellLabel(shot.cell)} ${shot.outcome}`;
}

function isRoundName(value: string): value is Round {
  return value === 'single' || value === 'salvo' || isPower(value);
}

function parseCompoundShots(body: string): readonly Shot[] | null {
  const tokens = splitShotTokens(body);
  if (tokens === null) return null;
  const shots: Shot[] = [];
  for (const token of tokens) {
    const shot = parseShotAction(token);
    if (!shot) return null;
    shots.push(shot);
  }
  return shots;
}

export function parseRound(
  action: string
): { round: Round; shots: readonly Shot[] } | null {
  const round = parsePublicRound(action.split('~', 1)[0] ?? '');
  if (!round) return null;
  const board = boardFor(actionMode(action));
  for (const shot of round.shots) {
    if (!board.contains(shot.cell)) return null;
    if (shot.ship && !board.ships.some((ship) => ship.id === shot.ship))
      return null;
    if (shot.cells && !shot.cells.every(board.contains)) return null;
  }
  return round;
}
function parsePublicRound(
  action: string
): { round: Round; shots: readonly Shot[] } | null {
  const mode = actionMode(action);
  if (mode === 'classic') {
    const shot = parseShotAction(action);
    return shot ? { round: 'single', shots: [shot] } : null;
  }
  const [, round, body, ...extra] = action.split('/');
  if (!body || extra.length || !round || !isRoundName(round)) return null;
  const shots = parseRoundBody(round, body, mode);
  if (!shots) return null;
  if (isNoTouch(mode) && shots.some(missingWreck)) return null;
  return { round, shots };
}

function parseRoundBody(round: Round, body: string, mode: string) {
  return round === 'radar' ? parseRadar(body, mode) : parseCompoundShots(body);
}
function parseRadar(body: string, mode: string): readonly Shot[] | null {
  const match = /^([^@]+)@([0-9])$/.exec(body);
  if (!match) return null;
  const shot = parseShotAction(match[1] ?? '');
  if (!shot) return null;
  const contacts = Number(match[2]);
  const area = radarArea(shot.cell, mode).length;
  if (
    shot.outcome === 'miss'
      ? contacts >= area
      : contacts === 0 || contacts > area
  )
    return null;
  return [{ ...shot, contacts }];
}
function missingWreck(shot: Shot): boolean {
  return shot.outcome === 'sunk' && shot.cells === undefined;
}

function splitShotTokens(body: string): readonly string[] | null {
  const parts = body.split('+');
  const tokens: string[] = [];
  for (const part of parts) {
    if (part.includes(':')) {
      tokens.push(part);
    } else if (tokens.length > 0 && isCell(part)) {
      const last = tokens.length - 1;
      tokens[last] = `${tokens[last]}+${part}`;
    } else {
      return null;
    }
  }
  return tokens.length > 0 ? tokens : null;
}

export function roundLabel(action: string): string {
  const { round, shots } = present(parseRound(action), 'resolved round');
  const label = shots.map(shotLabel).join(' · ');
  if (round === 'radar') return `radar · ${label} · ${shots[0]?.contacts}`;
  return round === 'single' ? label : `${round} · ${label}`;
}

export function strongestShot(input: string | readonly Shot[]): Shot | null {
  const shots = typeof input === 'string' ? parseRound(input)?.shots : input;
  return (
    shots?.find((shot) => shot.outcome === 'sunk') ??
    shots?.find((shot) => shot.outcome === 'hit') ??
    shots?.[0] ??
    null
  );
}
