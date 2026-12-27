import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import {
  directFaults,
  type SystemInvariant,
} from '@platform/deterministic-scenario-shared/system-definition';
import {
  type SystemTarget,
  systemTarget,
} from '@platform/deterministic-scenario-shared/system-target';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import fc from 'fast-check';
import { countedInputs, waitingInputs } from './accepted-inputs';
import type {
  InputQueue,
  QueueChoice,
  QueueFault,
  QueueRule,
} from './input-queue';
import { drainQueue, openInputQueue, QUEUE_ACTIONS } from './input-queue';

const LIMITS = fc.record({
  room: fc.integer({ min: 1, max: 5 }),
  lead: fc.integer({ min: 1, max: 7 }),
});

function isChoice(value: unknown): value is QueueChoice {
  return typeof value === 'object' && value !== null && 'room' in value;
}

function queueInvariant(
  rule: QueueRule,
  about: Pick<SystemInvariant<InputQueue>, 'contract' | 'severity' | 'evidence'>
): SystemInvariant<InputQueue> {
  return {
    ...about,
    id: `input-queue.${rule}`,
    domain: 'multiplayer',
    guarantee: 'safety',
    scope: 'the inputs of every player that one game server holds',
    timing: 'step',
    basis:
      'product/play/game-simulation-shared/tests/simulation-inputs.property.test.ts',
    trust: 'proven',
    needs: [],
    check: ({ surface }) => {
      const breach = surface.broken.get(rule);
      if (breach !== undefined)
        throw new BrokenContract(breach.claim, breach.evidence);
    },
  };
}

const QUEUE_INVARIANTS: readonly SystemInvariant<InputQueue>[] = [
  queueInvariant('inputs-are-taken-by-the-rules', {
    contract:
      'A game server takes an input exactly when its moment lies ahead within the allowed lead, its number is new and there is room. It names a reason that applies when it refuses one.',
    severity: 'high',
    evidence: 'the input and what was wrong with it',
  }),
  queueInvariant('taken-inputs-count-once-in-order', {
    contract:
      'Every input a server took reaches the game once, unchanged and at its moment, in the order of players and numbers. Only a later input of the same player that counted before it takes its place.',
    severity: 'critical',
    evidence: 'what the game got and what it should have got',
  }),
  queueInvariant('overtaken-inputs-free-their-room', {
    contract:
      'An input that can no longer count gives its place back at once, and nobody else loses one.',
    severity: 'medium',
    evidence: 'the player and how many inputs wait',
  }),
  {
    ...queueInvariant('drained-inputs-are-acknowledged', {
      contract:
        'After the last accepted tick, the queue is empty and the snapshot acknowledges exactly the last input that counted for each player, including across restarts.',
      severity: 'high',
      evidence:
        'the last tick, remaining inputs and expected and recorded input numbers',
    }),
    timing: 'settled',
    domain: 'recovery',
    guarantee: 'recovery',
  },
];

const QUEUE_FAULTS = {
  duplicateInput: {
    fault: 'message-duplication',
    level: 'ordinary',
    boundary: 'player to simulation input queue',
    contract: 'An accepted input can arrive again before or after it counts.',
  },
  startAgain: {
    fault: 'process-restart',
    level: 'ordinary',
    boundary: 'simulation input queue',
    contract:
      'After restoring the last snapshot, the server can receive pending inputs in reverse order.',
  },
} as const;

export function inputQueueTarget({
  fault,
}: {
  readonly fault?: QueueFault;
} = {}): SystemTarget<InputQueue> {
  return systemTarget<InputQueue>({
    id: 'games/arcade/input-queue',
    title: 'What a real-time game server does with the inputs of its players',
    domain: 'multiplayer',
    sources: [
      'product/play/game-simulation-shared/src/simulation-engine.ts',
      'product/play/game-simulation-shared/src/simulation-inputs.ts',
      'platform/turn-game/turn-game-shared/src/simulation.ts',
    ],
    mechanisms: ['invariant', 'model-based', 'fault-injection'],
    faults: QUEUE_FAULTS,
    watchFaults: directFaults((queue: InputQueue) => ({
      duplicateInput: {
        choices: queue.accepted.inputs.length,
        evidence: queue.duplicates,
      },
      startAgain: { choices: true, evidence: queue.server },
    })),
    simulation:
      'The production engine runs a game that only lists the inputs it gets. Room and lead are small, so that every limit is reached.',
    system: defineSystem<InputQueue, unknown>({
      name: 'input-queue',
      create: (_session, args) =>
        openInputQueue(isChoice(args) ? args : { room: 3, lead: 4 }, fault),
      runtimes: [
        defineRuntime({
          name: 'virtual',
          default: true,
          create: () => virtualTimeRuntime(),
        }),
      ],
      actions: QUEUE_ACTIONS,
    }),
    invariants: QUEUE_INVARIANTS,
    settle: ({ surface }) => drainQueue(surface),
    inputs: LIMITS,
    observe: ({ accepted, note }) => {
      const waiting = waitingInputs(accepted).length;
      return {
        note,
        waiting,
        room: accepted.limits.room - waiting,
        overtaken:
          accepted.inputs.length - countedInputs(accepted).length - waiting,
      };
    },
    maxSteps: 24,
  });
}
