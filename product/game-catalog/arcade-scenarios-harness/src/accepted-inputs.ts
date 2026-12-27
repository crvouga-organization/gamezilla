import type {
  SimulationInput,
  SimulationInputResult,
} from '@platform/turn-game-shared/simulation';

export type QueuedInput = SimulationInput<number>;

export function acknowledgesEveryPlayer(
  acknowledged: Readonly<Record<string, number>>,
  expected: ReadonlyMap<string, number>
): boolean {
  if (Object.keys(acknowledged).length !== expected.size) return false;
  for (const [player, sequence] of expected)
    if (acknowledged[player] !== sequence) return false;
  return true;
}

export type Refusal = Extract<
  SimulationInputResult,
  { readonly accepted: false }
>['reason'];

type QueueLimits = {
  readonly room: number;
  readonly lead: number;
};

export type AcceptedInputs = {
  readonly limits: QueueLimits;
  readonly inputs: QueuedInput[];
  now: number;
};

type Objection = readonly [
  reason: Refusal,
  applies: (accepted: AcceptedInputs, input: QueuedInput) => boolean,
];

function overtaken(
  { inputs }: AcceptedInputs,
  { playerId, sequence, tick }: QueuedInput,
  before: number
): boolean {
  return inputs.some(
    (other) =>
      other.playerId === playerId &&
      other.sequence > sequence &&
      other.tick < Math.min(tick, before)
  );
}

function isUsed(
  { inputs, now }: AcceptedInputs,
  { playerId, sequence }: QueuedInput
): boolean {
  return inputs.some(
    (other) =>
      other.playerId === playerId &&
      (other.sequence === sequence ||
        (other.sequence > sequence && other.tick <= now))
  );
}

export function waitingInputs(
  accepted: AcceptedInputs
): readonly QueuedInput[] {
  const { inputs, now } = accepted;
  return inputs.filter(
    (input) => input.tick > now && !overtaken(accepted, input, now + 1)
  );
}

function compareText(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

export function countedInputs(
  accepted: AcceptedInputs
): readonly QueuedInput[] {
  const { inputs, now } = accepted;
  return inputs
    .filter((input) => input.tick <= now && !overtaken(accepted, input, now))
    .toSorted(
      (a, b) =>
        a.tick - b.tick ||
        compareText(a.playerId, b.playerId) ||
        a.sequence - b.sequence
    );
}

const OBJECTIONS: readonly Objection[] = [
  ['late', ({ now }, { tick }) => tick <= now],
  ['future', ({ now, limits }, { tick }) => tick > now + limits.lead],
  ['duplicate', isUsed],
  [
    'full',
    (accepted) => waitingInputs(accepted).length >= accepted.limits.room,
  ],
];

function isCountable(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

export function objectionsTo(
  accepted: AcceptedInputs,
  input: QueuedInput
): readonly Refusal[] {
  if (!isCountable(input.sequence) || !isCountable(input.tick))
    return ['invalid'];
  return OBJECTIONS.filter(([, applies]) => applies(accepted, input)).map(
    ([reason]) => reason
  );
}
