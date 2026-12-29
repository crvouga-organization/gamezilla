import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import fc from 'fast-check';
import {
  type Change,
  DAY_MS,
  openServerThatForgets,
} from './known-mutations-fixture';

const START = '2026-12-28T19:00:00.000Z';
const HOUR_MS = 3_600_000;
const DEVICES = [
  { device: 'phone', clockAheadMs: 0 },
  { device: 'tablet', clockAheadMs: -40 * DAY_MS },
  { device: 'laptop', clockAheadMs: 6 * DAY_MS },
] as const;

const step = fc.oneof(
  fc.record({ kind: fc.constant('save'), device: fc.constantFrom(...DEVICES) }),
  fc.record({ kind: fc.constant('repeat'), pick: fc.nat(30) }),
  fc.record({
    kind: fc.constant('wait'),
    hours: fc.integer({ min: 1, max: 480 }),
  }),
  fc.record({
    kind: fc.constant('forget'),
    limit: fc.integer({ min: 1, max: 4 }),
  }),
  fc.record({ kind: fc.constant('rule'), allowed: fc.boolean() })
);

type Step = typeof step extends fc.Arbitrary<infer T> ? T : never;
type Server = Awaited<ReturnType<typeof openServerThatForgets>>;

function changeOf(
  server: Server,
  next: Step,
  sent: Change[]
): Change | undefined {
  if (next.kind === 'repeat') return sent[next.pick % Math.max(1, sent.length)];
  if (next.kind !== 'save') return undefined;
  const { device, clockAheadMs } = next.device;
  const change = server.change(`change-${sent.length}`, device, clockAheadMs);
  sent.push(change);
  return change;
}

async function passes(server: Server, next: Step): Promise<void> {
  if (next.kind === 'wait') server.wait(next.hours * HOUR_MS);
  if (next.kind === 'forget') await server.forget(next.limit);
  if (next.kind === 'rule') server.allow(next.allowed);
}

async function savesEachChangeOnce(
  server: Server,
  steps: readonly Step[]
): Promise<void> {
  await server.reset(START);
  const sent: Change[] = [];
  const saved = new Set<string>();
  for (const next of steps) {
    await passes(server, next);
    const change = changeOf(server, next, sent);
    if (change === undefined) continue;
    const isSaved = (await server.send(change)) === 'applied';
    if (isSaved) saved.add(change.id);
    expect(isSaved).toBe(saved.has(change.id));
    expect(server.effects()).toEqual([...saved]);
  }
}

test('no order of saving, repeating and forgetting saves a change twice', async () => {
  const server = await openServerThatForgets(START);
  try {
    await assertProperty(
      'known-mutations-save-once',
      fc.asyncProperty(fc.array(step, { maxLength: 40 }), (steps) =>
        savesEachChangeOnce(server, steps)
      )
    );
  } finally {
    await server.db.disconnect();
  }
});
