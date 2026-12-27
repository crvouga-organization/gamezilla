import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import type { QueuedInput } from '../src/accepted-inputs';
import type { QueueRule, QueueServer } from '../src/input-queue';
import { inputQueueTarget } from '../src/input-queue-target';
import { INPUT_QUEUE_TARGET } from '../src/targets';

function replacing(
  server: QueueServer,
  changed: Partial<QueueServer>
): QueueServer {
  return {
    enqueue: (input) => server.enqueue(input),
    advanceTicks: (ticks) => server.advanceTicks(ticks),
    snapshot: () => server.snapshot(),
    restore: (saved) => server.restore(saved),
    pendingFor: (player) => server.pendingFor(player),
    committedTick: () => server.committedTick(),
    ...changed,
  };
}

const saysYesToAUsedNumber = (server: QueueServer): Partial<QueueServer> => ({
  enqueue: (input) => {
    const answer = server.enqueue(input);
    return !answer.accepted && answer.reason === 'duplicate'
      ? { accepted: true }
      : answer;
  },
});

const losesWhatWasSent = (server: QueueServer): Partial<QueueServer> => ({
  enqueue: (input) => server.enqueue({ ...input, value: 0 }),
});

const holdsEveryPlace = (server: QueueServer): Partial<QueueServer> => {
  const taken: QueuedInput[] = [];
  return {
    enqueue: (input) => {
      const answer = server.enqueue(input);
      if (answer.accepted) taken.push({ ...input });
      return answer;
    },
    pendingFor: (player) =>
      taken.filter(
        ({ playerId, tick }) =>
          playerId === player && tick > server.committedTick()
      ).length,
  };
};

function defect(
  name: string,
  rule: QueueRule,
  changed: (server: QueueServer) => Partial<QueueServer>
): KnownDefect {
  return {
    name,
    breaks: `input-queue.${rule}`,
    faulty: inputQueueTarget({
      fault: (server) => replacing(server, changed(server)),
    }),
    correct: INPUT_QUEUE_TARGET,
  };
}

export const INPUT_QUEUE_RECOVERY_DEFECT = defect(
  'a queue that restores the game without remembering which inputs counted',
  'drained-inputs-are-acknowledged',
  (server) => ({
    restore: (saved) => server.restore({ ...saved, acknowledged: {} }),
  })
);

export const INPUT_QUEUE_DEFECTS: readonly KnownDefect[] = [
  INPUT_QUEUE_RECOVERY_DEFECT,
  defect(
    'says yes to a number that was used before',
    'inputs-are-taken-by-the-rules',
    saysYesToAUsedNumber
  ),
  defect(
    'forgets what a player sent',
    'taken-inputs-count-once-in-order',
    losesWhatWasSent
  ),
  defect(
    'keeps the place of an input that can no longer count',
    'overtaken-inputs-free-their-room',
    holdsEveryPlace
  ),
];
