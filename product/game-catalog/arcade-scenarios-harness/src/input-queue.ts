import { defineAction } from '@platform/test-runtime-shared/define-action';
import { anyPick, chosen } from '@product/game-scenarios-harness/draws';
import { FixedStepSimulation } from '@product/game-simulation-shared/simulation-engine';
import type { AcceptedInputs, QueuedInput, Refusal } from './accepted-inputs';
import {
  acknowledgesEveryPlayer,
  countedInputs,
  objectionsTo,
  waitingInputs,
} from './accepted-inputs';

type Position = readonly QueuedInput[];

export type QueueServer = Pick<
  FixedStepSimulation<Position, number>,
  | 'enqueue'
  | 'advanceTicks'
  | 'snapshot'
  | 'restore'
  | 'pendingFor'
  | 'committedTick'
>;

export type QueueFault = (server: QueueServer) => QueueServer;

export type QueueChoice = AcceptedInputs['limits'];

export type QueueRule =
  | 'inputs-are-taken-by-the-rules'
  | 'taken-inputs-count-once-in-order'
  | 'drained-inputs-are-acknowledged'
  | 'overtaken-inputs-free-their-room';

type Breach = { readonly claim: string; readonly evidence: string };

export type InputQueue = {
  readonly open: () => QueueServer;
  readonly broken: Map<QueueRule, Breach>;
  server: QueueServer;
  accepted: AcceptedInputs;
  sent: number;
  duplicates: number;
  note: string;
};

const PLAYERS = ['white', 'black', 'red'] as const;
const NUMBERS = [-3, -2, -1, 0, 1, 1, 1, 1, 2, 3] as const;
const MOST_TICKS = 4;
const SEED = 'input-queue';
const REUSED_PACKET = -1;
const WRONG_WITH_IT: Readonly<Record<Refusal, string>> = {
  invalid: 'without a number or a moment',
  late: 'for a moment that has passed',
  future: 'for a moment too far ahead',
  duplicate: 'with a used number',
  full: 'although every place was taken',
};
const IMPOSSIBLE = [
  0,
  -1,
  1.5,
  Number.NaN,
  Number.POSITIVE_INFINITY,
  Number.MAX_SAFE_INTEGER + 1,
] as const;

export function openInputQueue(
  { room, lead }: QueueChoice,
  fault: QueueFault = (server) => server
): InputQueue {
  const open = (): QueueServer =>
    fault(
      new FixedStepSimulation<Position, number>(
        [],
        (used, inputs) => [...used, ...inputs],
        {
          tickRate: 60,
          maxCatchUpTicks: MOST_TICKS,
          maxQueuedInputs: room,
          maxInputLeadTicks: lead,
          seed: SEED,
        }
      )
    );
  return {
    open,
    broken: new Map(),
    server: open(),
    accepted: { limits: { room, lead }, inputs: [], now: 0 },
    sent: 0,
    duplicates: 0,
    note: 'open',
  };
}

function report(
  { broken }: InputQueue,
  rule: QueueRule,
  { claim, evidence }: Breach
): void {
  if (!broken.has(rule)) broken.set(rule, { claim, evidence });
}

function named({ playerId, sequence, tick, value }: QueuedInput): string {
  return `${playerId} #${String(sequence)} (${String(value)}) for tick ${String(tick)}`;
}

function handOver(server: QueueServer, input: QueuedInput): Refusal | null {
  const packet = { ...input };
  const answer = server.enqueue(packet);
  packet.value = REUSED_PACKET;
  return answer.accepted ? null : answer.reason;
}

function offer(queue: InputQueue, input: QueuedInput): void {
  const { server, accepted } = queue;
  const [objection, ...others] = objectionsTo(accepted, input);
  const refusal = handOver(server, input);
  const about = `${named(input)} sent at tick ${String(accepted.now)}`;
  queue.note = refusal ?? 'taken';
  if (refusal === null) {
    accepted.inputs.push(input);
    if (objection !== undefined)
      report(queue, 'inputs-are-taken-by-the-rules', {
        claim: `the server took an input ${WRONG_WITH_IT[objection]}`,
        evidence: about,
      });
  } else if (refusal !== objection && !others.includes(refusal))
    report(queue, 'inputs-are-taken-by-the-rules', {
      claim: `the server refused an input as ${refusal} without that reason`,
      evidence: `${about}, which ${objection === undefined ? 'nothing was wrong with' : `is one ${WRONG_WITH_IT[objection]}`}`,
    });
}

function compareWithTheRules(queue: InputQueue): void {
  const { server, accepted } = queue;
  const used = server.snapshot().state.map(named).join(', ');
  const counted = countedInputs(accepted).map(named).join(', ');
  if (used !== counted)
    report(queue, 'taken-inputs-count-once-in-order', {
      claim: 'the game got other inputs than the server had taken for it',
      evidence: `the game got ${used || 'nothing'} instead of ${counted || 'nothing'}`,
    });
  const waiting = waitingInputs(accepted);
  for (const player of PLAYERS) {
    const held = server.pendingFor(player);
    const expected = waiting.filter(({ playerId }) => playerId === player);
    if (held !== expected.length)
      report(queue, 'overtaken-inputs-free-their-room', {
        claim: 'the server holds room for inputs that can no longer count',
        evidence: `${String(held)} of ${player} wait instead of ${String(expected.length)} at tick ${String(accepted.now)}`,
      });
  }
}

function going({ broken }: InputQueue): boolean {
  return broken.size === 0;
}

function latestNumber({ accepted }: InputQueue, player: string): number {
  return accepted.inputs.reduce(
    (latest, { playerId, sequence }) =>
      playerId === player ? Math.max(latest, sequence) : latest,
    0
  );
}

function sendInput(
  queue: InputQueue,
  player: string,
  { sequence, tick }: Pick<QueuedInput, 'sequence' | 'tick'>
): void {
  queue.sent += 1;
  offer(queue, { playerId: player, sequence, tick, value: queue.sent });
  compareWithTheRules(queue);
}

const send = defineAction<InputQueue, [number, number, number]>({
  name: 'send',
  enabled: going,
  weight: 6,
  sample: () => (rng) => [anyPick(rng), anyPick(rng), anyPick(rng)],
  act: (queue, seat, number, ahead) => {
    const player = chosen(PLAYERS, seat);
    const { now, limits } = queue.accepted;
    sendInput(queue, player, {
      sequence: Math.max(
        1,
        latestNumber(queue, player) + chosen(NUMBERS, number)
      ),
      tick: Math.max(1, now + (ahead % (limits.lead + 2))),
    });
  },
});

const sendImpossible = defineAction<InputQueue, [number, number, number]>({
  name: 'sendImpossible',
  enabled: going,
  weight: 0.5,
  sample: () => (rng) => [anyPick(rng), anyPick(rng), anyPick(rng) % 2],
  act: (queue, seat, pick, part) => {
    const player = chosen(PLAYERS, seat);
    const value = chosen(IMPOSSIBLE, pick);
    const sequence = latestNumber(queue, player) + 1;
    const tick = queue.accepted.now + 1;
    sendInput(
      queue,
      player,
      part === 0 ? { sequence: value, tick } : { sequence, tick: value }
    );
  },
});

function advanceQueue(queue: InputQueue, ticks: number): void {
  for (let count = 0; count < ticks; count += 1) {
    queue.server.advanceTicks(1);
    queue.accepted.now++;
    compareWithTheRules(queue);
  }
}

export function drainQueue(queue: InputQueue): void {
  const { accepted, server } = queue;
  const through = Math.max(
    accepted.now,
    ...accepted.inputs.map(({ tick }) => tick)
  );
  advanceQueue(queue, through - accepted.now);
  const expected = new Map(
    countedInputs(accepted).map(({ playerId, sequence }) => [
      playerId,
      sequence,
    ])
  );
  const { tick, acknowledged } = server.snapshot();
  const pending = PLAYERS.map((player) => server.pendingFor(player));
  if (
    tick !== through ||
    pending.some((count) => count !== 0) ||
    !acknowledgesEveryPlayer(acknowledged, expected)
  )
    report(queue, 'drained-inputs-are-acknowledged', {
      claim: 'the drained queue lost track of the last input that counted',
      evidence: JSON.stringify({
        through,
        tick,
        pending,
        acknowledged,
        expected: Object.fromEntries(expected),
      }),
    });
}

const run = defineAction<InputQueue, [number]>({
  name: 'run',
  enabled: going,
  weight: 3,
  sample: () => (rng) => [1 + (anyPick(rng) % MOST_TICKS)],
  act: (queue, ticks) => {
    advanceQueue(queue, ticks);
    queue.note = 'ran';
  },
});

const duplicateInput = defineAction<InputQueue, [number]>({
  name: 'duplicateInput',
  enabled: (queue) => going(queue) && queue.accepted.inputs.length > 0,
  sample: () => (rng) => [anyPick(rng)],
  act: (queue, pick) => {
    offer(queue, chosen(queue.accepted.inputs, pick));
    queue.duplicates++;
    compareWithTheRules(queue);
  },
});

const startAgain = defineAction<InputQueue>({
  name: 'startAgain',
  enabled: going,
  weight: 1,
  act: (queue) => {
    const { accepted } = queue;
    const { limits, inputs, now } = accepted;
    const server = queue.open();
    server.restore(queue.server.snapshot());
    queue.server = server;
    queue.accepted = {
      limits,
      now,
      inputs: inputs.filter(({ tick }) => tick <= now),
    };
    for (const input of inputs.toReversed())
      if (input.tick > now) offer(queue, input);
    compareWithTheRules(queue);
    queue.note = 'started again';
  },
});

export const QUEUE_ACTIONS = [
  send,
  sendImpossible,
  run,
  duplicateInput,
  startAgain,
] as const;
