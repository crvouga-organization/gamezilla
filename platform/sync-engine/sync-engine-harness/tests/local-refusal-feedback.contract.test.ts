import { expect, test } from 'bun:test';
import type { HarnessClient } from '@platform/sync-engine-harness/client';
import { exampleSystem } from '@platform/sync-engine-harness/example-app-system';
import { pendingNote } from '@platform/sync-engine-harness/mutations';
import { liveNote } from '@platform/sync-engine-harness/reads';
import { exampleMutationRegistry } from '@platform/sync-engine-harness/registries';
import {
  addClient,
  mutate,
} from '@platform/sync-engine-harness/regression-actions';
import {
  crash,
  netSet,
  restart,
} from '@platform/sync-engine-harness/regression-random-faults-actions';
import type { SyncHarness } from '@platform/sync-engine-harness/scenario-system';
import { lastMutationOk } from '@platform/sync-engine-harness/sync-observations';
import type { Run } from '@platform/test-runtime-shared/run-types';

const localNote = { ...pendingNote, pendingUx: 'local' as const };
const NOTE = { id: 'Groceries', title: 'Groceries' };

type Feedback = ReturnType<HarnessClient['engine']['mutationFeedback']>;
type Refusal = ReturnType<Feedback['getSnapshot']>[number];

async function feedbackFor(
  s: Run<SyncHarness>,
  label: string
): Promise<Feedback> {
  const client = await s.read((h) => h.clients.get('alice'));
  if (client === undefined) throw new Error(`No ${label}`);
  return client.engine.mutationFeedback(localNote.name, { id: NOTE.id });
}

async function refuseLocally(
  s: Run<SyncHarness>,
  feedback: Feedback
): Promise<Refusal | undefined> {
  await s.apply(netSet, 'alice', 'sync', 'hold');
  await s.apply(mutate, 'alice', localNote, {
    ...NOTE,
    body: 'locally-refused',
  });
  expect(await s.read(lastMutationOk, 'alice')).toBe(false);
  expect(await s.read(liveNote, 'alice', NOTE.id)).toMatchObject({
    body: 'milk',
  });
  await s.until(() => feedback.getSnapshot()[0]?.status, {
    pred: (status) => status === 'rejected',
  });
  const refusal = feedback.getSnapshot()[0];
  expect(refusal).toMatchObject({ status: 'rejected', code: 'LOCAL_REFUSAL' });
  return refusal;
}

async function saveAfterRecovery(
  s: Run<SyncHarness>,
  feedback: Feedback,
  refusal: Refusal | undefined
): Promise<void> {
  await s.apply(mutate, 'alice', localNote, { ...NOTE, body: 'bread' });
  expect(await s.read(lastMutationOk, 'alice')).toBe(true);
  await s.until(() => feedback.getSnapshot()[0]?.status, {
    pred: (status) => status === 'confirmed',
  });
  expect(feedback.getSnapshot()[0]?.mutationId).not.toBe(refusal?.mutationId);
  await s.until((h) => liveNote(h, 'bob', NOTE.id), {
    pred: (row) => row?.body === 'bread',
  });
}

test('a local refusal rolls back the choice and remains visible after reopening', async () => {
  // regression: sync-local-refusal-feedback-lost-on-reopen
  await using s = await exampleSystem.run({
    seed: 1,
    args: { clientCount: 0 },
  });
  await s.apply(addClient, {
    id: 'alice',
    mutationRegistry: {
      ...exampleMutationRegistry,
      [localNote.name]: localNote,
    },
  });
  await s.apply(addClient, 'bob');
  await s.apply(mutate, 'alice', localNote, { ...NOTE, body: 'milk' });
  await s.until((h) => liveNote(h, 'bob', NOTE.id), {
    pred: (row) => row?.body === 'milk',
  });
  let feedback = await feedbackFor(s, 'Alice');
  let stop = feedback.subscribe(() => undefined);
  await s.until(() => feedback.getSnapshot()[0]?.status, {
    pred: (status) => status === 'confirmed',
  });
  const refusal = await refuseLocally(s, feedback);
  stop();
  await s.apply(crash, 'alice');
  await s.apply(restart, 'alice', { preserveLocalDb: true });
  feedback = await feedbackFor(s, 'reopened Alice');
  stop = feedback.subscribe(() => undefined);
  await s.until(() => feedback.getHydrated());
  expect(feedback.getSnapshot()[0]).toEqual(refusal);
  await s.apply(netSet, 'alice', 'sync', 'ok');
  await s.advanceTime(1_000);
  expect(await s.read(liveNote, 'bob', NOTE.id)).toMatchObject({
    body: 'milk',
  });
  await saveAfterRecovery(s, feedback, refusal);
  stop();
});
