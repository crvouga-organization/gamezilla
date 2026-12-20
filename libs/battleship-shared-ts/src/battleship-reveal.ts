import { boardFor } from './battleship-board';
import { type Fleet, parseFleet, shipAt } from './battleship-fleet';
import {
  fleetHasTouchingShips,
  isNoTouch,
  radarContacts,
} from './battleship-spacing';
import type { BattleshipPosition, Shot } from './shot-codec';

function pack(fleet: Fleet) {
  return fleet.map((ship) => ship.bow + ship.orientation).join('.');
}

function unpack(code: string, mode?: string) {
  const board = boardFor(mode);
  const places = code.split('.');
  if (places.length !== board.ships.length) return null;
  return parseFleet(
    'fleet:' + board.ships.map(({ id }, i) => id + '@' + places[i]).join(';'),
    board
  );
}

export function revealOnVictory(
  action: string,
  battle: BattleshipPosition,
  setups: { white: string; black: string }
) {
  if (!battle.winner) return action;
  const white = parseFleet(setups.white, boardFor(battle.mode));
  const black = parseFleet(setups.black, boardFor(battle.mode));
  return white && black
    ? action + '~' + pack(white) + '~' + pack(black)
    : action;
}

function agrees(fleet: Fleet, shots: readonly Shot[]) {
  const scan = shots.find((shot) => shot.contacts !== undefined);
  if (scan && radarContacts(fleet, scan.cell) !== scan.contacts) return false;
  return matchesOutcomes(fleet, shots);
}
function matchesOutcomes(fleet: Fleet, shots: readonly Shot[]) {
  const hits = new Set<string>();
  for (const shot of shots) {
    const ship = shipAt(fleet, shot.cell);
    if (!ship) {
      if (shot.outcome !== 'miss') return false;
      continue;
    }
    hits.add(shot.cell);
    const sunk = ship.cells.every((cell) => hits.has(cell));
    if (shot.outcome !== (sunk ? 'sunk' : 'hit')) return false;
    if (sunk && shot.ship !== ship.ship) return false;
    if (shot.cells && shot.cells.join('+') !== ship.cells.join('+'))
      return false;
  }
  return true;
}

export function revealedFleets(battle: BattleshipPosition) {
  if (!battle.winner) return null;
  const parts = battle.actions.at(-1)?.split('~');
  if (!parts || parts.length !== 3) return null;
  const white = unpack(parts[1] ?? '', battle.mode);
  const black = unpack(parts[2] ?? '', battle.mode);
  if (!white || !black) return null;
  return validateFleets(battle, white, black);
}
function validateFleets(
  battle: BattleshipPosition,
  white: Fleet,
  black: Fleet
) {
  if (
    isNoTouch(battle.mode) &&
    (fleetHasTouchingShips(white) || fleetHasTouchingShips(black))
  )
    return null;
  return agrees(white, battle.shots.black) && agrees(black, battle.shots.white)
    ? { white, black }
    : null;
}

export function validateReveal(battle: BattleshipPosition) {
  return !battle.actions.at(-1)?.includes('~') ||
    revealedFleets(battle) !== null
    ? battle
    : null;
}
