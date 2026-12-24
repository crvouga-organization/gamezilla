import type { ReadGameRecord } from '@product/game-session-harness/harness-game';
import { GAME_SIDES } from '@platform/turn-game-shared/game-rules';

type WordTilesRecord = {
  readonly metadata: {
    readonly participants: readonly { readonly name: string }[];
    readonly outcome: ReadGameRecord['result'];
    readonly timeControl: {
      readonly minutes: number;
      readonly incrementSeconds: number;
      readonly daysPerMove: number;
    } | null;
  };
  readonly moves: readonly string[];
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isResult(value: unknown, seats: number): boolean {
  const sides = GAME_SIDES.slice(0, seats);
  if (!Array.isArray(value))
    return [...sides, 'draw', null].some((result) => result === value);
  const winners = sides.filter((side) => value.includes(side));
  return (
    winners.length > 1 &&
    winners.length < sides.length &&
    JSON.stringify(winners) === JSON.stringify(value)
  );
}

function isParticipant(value: unknown): boolean {
  if (!isObject(value)) return false;
  const { name } = value;
  return typeof name === 'string';
}

function isTimeControl(value: unknown): boolean {
  if (!isObject(value)) return false;
  const { minutes, incrementSeconds, daysPerMove } = value;
  return (
    typeof minutes === 'number' &&
    typeof incrementSeconds === 'number' &&
    typeof daysPerMove === 'number'
  );
}

function isWordTilesRecord(value: unknown): value is WordTilesRecord {
  if (!isObject(value)) return false;
  const { metadata, moves } = value;
  if (!isObject(metadata)) return false;
  const { participants, outcome, timeControl } = metadata;
  return (
    Array.isArray(participants) &&
    participants.every(isParticipant) &&
    isResult(outcome, participants.length) &&
    (timeControl === null || isTimeControl(timeControl)) &&
    Array.isArray(moves) &&
    moves.every((move) => typeof move === 'string')
  );
}

export function readWordTilesRecord(record: string): ReadGameRecord {
  const parsed: unknown = JSON.parse(record);
  if (!isWordTilesRecord(parsed))
    throw new Error('the word tiles record is malformed');
  const read = parsed;
  const clock = read.metadata.timeControl;
  return {
    firstSide: read.metadata.participants[0]?.name ?? null,
    secondSide: read.metadata.participants[1]?.name ?? null,
    participants: read.metadata.participants.map((p) => p.name),
    result: read.metadata.outcome,
    clockChoice:
      clock === null
        ? null
        : clock.daysPerMove > 0
          ? `${clock.daysPerMove}d`
          : `${clock.minutes}+${clock.incrementSeconds}`,
    moves: read.moves,
  };
}
