import type { MultiplayerGame, MultiplayerSide } from './game-state';
import { clockRunning } from './multiplayer-clock';
import { MULTIPLAYER_SIDES, multiplayerSideOf } from './multiplayer-roster';
import { timeControlOf } from './time-control';

type TurnTime = {
  side: MultiplayerSide;
  spentMs: number;
  remainingMs: number;
};

function valid(ms: number | null | undefined): ms is number {
  return typeof ms === 'number' && Number.isSafeInteger(ms) && ms >= 0;
}

function runningMove(before: MultiplayerGame, after: MultiplayerGame) {
  return (
    before.id === after.id &&
    before.revision + 1 === after.revision &&
    clockRunning(before)
  );
}

export function encodeTurnTime(
  before: MultiplayerGame,
  after: MultiplayerGame
) {
  if (!runningMove(before, after)) return;
  const control = timeControlOf(before.time_control);
  const side = multiplayerSideOf(before, before.turn);
  if (!control || control.daysPerMove || !side) return;
  const balance = before[`${side}_ms`];
  const remainingMs = after[`${side}_ms`];
  if (!valid(balance) || !valid(remainingMs)) return;
  const spentMs = balance + control.incrementSeconds * 1000 - remainingMs;
  if (!valid(spentMs) || spentMs > balance) return;
  return [after.revision, side, spentMs, remainingMs].join(',') + ';';
}

function parseEntry(entry: string) {
  const fields = /^(\d+),([a-z]+),(\d+),(\d+)$/.exec(entry);
  if (!fields) return;
  const side = MULTIPLAYER_SIDES.find((s) => s === fields[2]);
  const ply = Number(fields[1]);
  const spentMs = Number(fields[3]);
  const remainingMs = Number(fields[4]);
  if (!side || !valid(ply) || !valid(spentMs) || !valid(remainingMs)) return;
  return { ply, time: { side, spentMs, remainingMs } };
}

export function decodeTurnTimes(
  text: string | null | undefined,
  moveCount: number
): (TurnTime | null)[] | undefined {
  if (!text || !text.endsWith(';') || !valid(moveCount) || !moveCount) return;
  const times = new Array<TurnTime | null>(moveCount).fill(null);
  let previous = 0;
  for (const entry of text.slice(0, -1).split(';')) {
    const value = parseEntry(entry);
    if (!value || value.ply <= previous || value.ply > moveCount) return;
    times[value.ply - 1] = value.time;
    previous = value.ply;
  }
  return times;
}
