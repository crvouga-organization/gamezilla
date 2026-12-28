import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';

type DraftChanges = readonly GameSessionInput[];

const KEEPS_SEATS: readonly GameSessionInput['operation'][] = [
  'swap',
  'clock',
  'untimed',
];

function withClock(
  previous: DraftChanges,
  input: Extract<GameSessionInput, { operation: 'clock' | 'untimed' }>
): DraftChanges {
  const rest = previous.filter(
    (change) => change.operation !== 'clock' && change.operation !== 'untimed'
  );
  return input.operation === 'untimed' ? rest : [...rest, input];
}

function withSeat(
  previous: DraftChanges,
  input: Extract<GameSessionInput, { operation: 'difficulty' | 'open' }>
): DraftChanges {
  const swap = previous.findLastIndex((change) => change.operation === 'swap');
  const rest = previous.filter(
    (change, index) =>
      index < swap ||
      (change.operation !== 'difficulty' && change.operation !== 'open') ||
      change.side !== input.side
  );
  return input.operation === 'open' && swap < 0 ? rest : [...rest, input];
}

function withSwap(
  previous: DraftChanges,
  input: Extract<GameSessionInput, { operation: 'swap' }>,
  sides: number
): DraftChanges {
  const settled = previous.findLastIndex(
    (change) => !KEEPS_SEATS.includes(change.operation)
  );
  const loose = (change: GameSessionInput, index: number): boolean =>
    index > settled && change.operation === 'swap';
  return previous.filter(loose).length + 1 < sides
    ? [...previous, input]
    : previous.filter((change, index) => !loose(change, index));
}

export function withDraftChange(
  previous: DraftChanges,
  input: GameSessionInput,
  sides: number
): DraftChanges {
  switch (input.operation) {
    case 'clock':
    case 'untimed':
      return withClock(previous, input);
    case 'difficulty':
    case 'open':
      return withSeat(previous, input);
    case 'swap':
      return withSwap(previous, input, sides);
    default:
      return [...previous, input];
  }
}
