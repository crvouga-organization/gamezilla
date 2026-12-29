import { afterAll, beforeAll, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { assertProperty } from '@platform/property-shared/assert-property';
import type { AttemptCommand } from '@product/game-puzzle-shared/attempt-types';
import fc from 'fast-check';
import {
  type ClimbDevice,
  type Outcome,
  openClimbDevice,
  type SentStep,
} from './climb-devices';

type Move = {
  readonly command: AttemptCommand;
  readonly pauseMs: number;
  readonly sendsAfter: boolean;
};

type Evening = {
  readonly attemptId: string;
  readonly moves: readonly Move[];
  readonly elsewhereAt: number | null;
};

type Pair = { readonly phone: ClimbDevice; readonly server: ClimbDevice };

const STARTED_AT_MS = 1_000_000;
const COMMANDS: readonly AttemptCommand[] = [
  { kind: 'play', action: 'up' },
  { kind: 'play', action: 'down' },
  { kind: 'play', action: 'up', hint: true },
  { kind: 'undo' },
  { kind: 'redo' },
];

const pauses = fc.oneof(
  { weight: 4, arbitrary: fc.integer({ min: 0, max: 20_000 }) },
  { weight: 1, arbitrary: fc.integer({ min: 200_000, max: 900_000 }) },
  { weight: 1, arbitrary: fc.integer({ min: -30_000, max: -1 }) }
);

const evenings: fc.Arbitrary<Evening> = fc.record({
  attemptId: fc.uuid(),
  moves: fc.array(
    fc.record({
      command: fc.constantFrom(...COMMANDS),
      pauseMs: pauses,
      sendsAfter: fc.nat({ max: 5 }).map((drawn) => drawn === 0),
    }),
    { minLength: 1, maxLength: 14 }
  ),
  elsewhereAt: fc.option(fc.nat({ max: 13 }), { nil: null }),
});

const pairs: Pair[] = [];

beforeAll(async () => {
  for (let index = 0; index < 2; index += 1)
    pairs.push({
      phone: await openClimbDevice(),
      server: await openClimbDevice(),
    });
});

afterAll(async () => {
  for (const { phone, server } of pairs) {
    await phone.close();
    await server.close();
  }
});

async function receive(
  device: ClimbDevice,
  sent: readonly SentStep[]
): Promise<void> {
  for (const step of sent)
    expect(await device.step(step, { alone: true })).toBeTrue();
}

function stepElsewhere(attemptId: string, atMs: number): SentStep {
  return {
    atMs,
    args: {
      attemptId,
      parentId: `${attemptId}-start`,
      positionId: `${attemptId}-elsewhere`,
      command: { kind: 'play', action: 'up' },
    },
  };
}

async function play(
  { phone, server }: Pair,
  { attemptId, moves, elsewhereAt }: Evening,
  alone: boolean
) {
  for (const device of [phone, server])
    await device.begin(attemptId, STARTED_AT_MS);
  const sent: SentStep[] = [];
  const taken: boolean[] = [];
  let atMs = STARTED_AT_MS;
  let last = `${attemptId}-start`;
  const share = async () => {
    const steps = await phone.send();
    sent.push(...steps);
    await receive(server, steps);
  };
  for (const [index, { command, pauseMs, sendsAfter }] of moves.entries()) {
    if (index === elsewhereAt)
      await server.step(stepElsewhere(attemptId, atMs + 1), { alone: true });
    atMs += pauseMs;
    const positionId = `${attemptId}-${String(index)}`;
    const args = { attemptId, parentId: last, positionId, command };
    const isTaken = await phone.step({ args, atMs }, { alone });
    taken.push(isTaken);
    if (isTaken) last = positionId;
    if (sendsAfter) await share();
  }
  await share();
  return { sent, taken, last };
}

function withoutDuration(outcome: Outcome): Outcome {
  return {
    ...outcome,
    completions: outcome.completions.map(
      ({ best_duration_ms: _spent, ...rest }) => rest
    ),
  };
}

test('steps sent together leave what the same steps leave when each is sent alone, also when they run again', async () => {
  await assertProperty(
    'joined steps equal single steps',
    fc.asyncProperty(evenings, async (evening) => {
      const [joining, plain] = [
        present(pairs[0], 'the pair that joins steps'),
        present(pairs[1], 'the pair that sends each step'),
      ];
      const { attemptId, elsewhereAt, moves } = evening;
      const joined = await play(joining, evening, false);
      const single = await play(plain, evening, true);
      const { last } = single;
      expect(joined.taken).toEqual(single.taken);

      const seen = await plain.phone.outcome(attemptId, last);
      expect(await joining.phone.outcome(attemptId, last)).toEqual(seen);
      await receive(joining.phone, joined.sent);
      expect(await joining.phone.outcome(attemptId, last)).toEqual(seen);
      expect(await joining.phone.keptPositions(attemptId)).toBeLessThanOrEqual(
        joined.sent.length + 1
      );

      const isElsewhereToo = elsewhereAt !== null && elsewhereAt < moves.length;
      const compared = isElsewhereToo
        ? withoutDuration
        : (outcome: Outcome) => outcome;
      expect(compared(await joining.server.outcome(attemptId, last))).toEqual(
        compared(await plain.server.outcome(attemptId, last))
      );
    }),
    { maxRuns: 80 }
  );
}, 60_000);
