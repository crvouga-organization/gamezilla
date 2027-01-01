import { present } from '@platform/assert-shared/present';
import { boardFor, HULLS, isShipId, type ShipId } from './battleship-board';
import { ALL_CELLS, cellLabel, isCell } from './battleship-grid';
import {
  actionMode,
  type BattleMode,
  isPower,
  type Power,
  type Round,
} from './battleship-rounds';
import { hasDrops } from './battleship-salvo';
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
      ...HULLS.map(({ id: ship }): Shot => ({ cell, outcome: 'sunk', ship })),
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
  readonly drops?: Readonly<Record<BattleshipSide, string | null>>;
  readonly inventory?: Readonly<Record<BattleshipSide, readonly Power[]>>;
  readonly actions: readonly string[];
  readonly shots: Readonly<Record<BattleshipSide, readonly Shot[]>>;
  readonly turn: BattleshipSide;
  readonly winner: BattleshipSide | null;
};

export type ParsedRound = {
  readonly round: Round;
  readonly shots: readonly Shot[];
  readonly earned?: Power;
  readonly spawn?: string;
};

export function otherSide(side: BattleshipSide): BattleshipSide {
  return side === 'white' ? 'black' : 'white';
}

function parseShotAction(action: string): Shot | null {
  const simple = SHOTS.get(action);
  if (simple) return simple;
  const [cell, outcome, ship, list, extra] = action.split(':', 5);
  if (
    list === undefined ||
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

function shotLabel(shot: Shot): string {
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

function stripSpawnSuffix(
  body: string,
  allowDrops: boolean
): { readonly rest: string; readonly spawn?: string } | null {
  const at = body.indexOf('?');
  if (at === -1) return { rest: body };
  const spawn = body.slice(at + 1);
  return allowDrops && isCell(spawn)
    ? { rest: body.slice(0, at), spawn }
    : null;
}

function stripEarnSuffix(
  body: string,
  allowDrops: boolean
): { readonly core: string; readonly earned?: Power } | null {
  const at = body.indexOf('*');
  if (at === -1) return { core: body };
  const earned = body.slice(at + 1);
  return allowDrops && isPower(earned)
    ? { core: body.slice(0, at), earned }
    : null;
}

function splitDropSuffixes(body: string, allowDrops: boolean) {
  const withSpawn = stripSpawnSuffix(body, allowDrops);
  if (!withSpawn) return null;
  const withEarn = stripEarnSuffix(withSpawn.rest, allowDrops);
  if (!withEarn || !withEarn.core) return null;
  return {
    body: withEarn.core,
    ...(withEarn.earned === undefined ? {} : { earned: withEarn.earned }),
    ...(withSpawn.spawn === undefined ? {} : { spawn: withSpawn.spawn }),
  };
}

function shotFitsBoard(
  shot: Shot,
  board: ReturnType<typeof boardFor>
): boolean {
  if (!board.contains(shot.cell)) return false;
  if (shot.ship && !board.ships.some((ship) => ship.id === shot.ship))
    return false;
  return !shot.cells || shot.cells.every(board.contains);
}

export function parseRound(action: string): ParsedRound | null {
  const round = parsePublicRound(action.split('~', 1)[0] ?? '');
  if (!round) return null;
  const board = boardFor(actionMode(action));
  if (round.spawn !== undefined && !board.contains(round.spawn)) return null;
  return round.shots.every((shot) => shotFitsBoard(shot, board)) ? round : null;
}

function buildParsedRound(
  round: Round,
  shots: readonly Shot[],
  split: { readonly earned?: Power; readonly spawn?: string }
): ParsedRound {
  return {
    round,
    shots,
    ...(split.earned === undefined ? {} : { earned: split.earned }),
    ...(split.spawn === undefined ? {} : { spawn: split.spawn }),
  };
}

function parseModeRound(action: string, mode: BattleMode): ParsedRound | null {
  const [, round, rawBody, ...extra] = action.split('/');
  if (!rawBody || extra.length || !round || !isRoundName(round)) return null;
  const split = splitDropSuffixes(rawBody, hasDrops(mode));
  if (!split) return null;
  const shots = parseRoundBody(round, split.body, mode);
  if (!shots || (isNoTouch(mode) && shots.some(missingWreck))) return null;
  return buildParsedRound(round, shots, split);
}

function parsePublicRound(action: string): ParsedRound | null {
  const mode = actionMode(action);
  if (mode !== 'classic') return parseModeRound(action, mode);
  const shot = parseShotAction(action);
  return shot ? { round: 'single', shots: [shot] } : null;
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
  const { round, shots, earned } = present(
    parseRound(action),
    'resolved round'
  );
  const label = shots.map(shotLabel).join(' · ');
  const base =
    round === 'radar'
      ? `radar · ${label} · ${shots[0]?.contacts}`
      : round === 'single'
        ? label
        : `${round} · ${label}`;
  return earned === undefined ? base : `${base} · +${earned}`;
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
