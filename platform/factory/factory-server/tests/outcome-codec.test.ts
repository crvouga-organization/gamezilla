import { expect, test } from 'bun:test';
import { jobKey, type Outcome } from '@platform/factory-shared/work';
import { parseOutcome } from '../src/outcome-codec';

const item = {
  id: '12',
  title: 'Fix',
  body: 'Example',
  ready: true,
  closes: true,
};
const base = 'a'.repeat(40);

test('a result survives the hand-over between the two jobs unchanged', async () => {
  const job = { item, base, key: await jobKey(item, base) };
  const outcomes: Outcome[] = [
    { kind: 'idle' },
    { kind: 'saved', job },
    { kind: 'triage', job, reason: 'Checks failed 3 times' },
    { kind: 'proposal', job, changes: [{ path: 'docs/a.md', content: 'x' }] },
  ];
  for (const outcome of outcomes)
    expect(parseOutcome(JSON.stringify(outcome))).toEqual(outcome);
});

test('a worker result in an unknown shape is refused', async () => {
  const job = { item, base, key: await jobKey(item, base) };
  for (const bad of [
    {},
    { kind: 'proposal', job, changes: 'x' },
    { kind: 'proposal', job: { ...job, base: 'main' }, changes: [] },
    { kind: 'proposal', job: { ...job, key: 'key' }, changes: [] },
    { kind: 'triage', job: { ...job, item: { ...item, id: 1 } } },
    { kind: 'triage', job: { ...job, item: { ...item, id: '../1' } } },
    { kind: 'proposal', job, changes: [{ path: 1, content: 'x' }] },
  ])
    expect(() => parseOutcome(JSON.stringify(bad))).toThrow('unknown shape');
  expect(parseOutcome('{"kind":"idle"}')).toEqual({ kind: 'idle' });
});
