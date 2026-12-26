import { expect, test } from 'bun:test';
import type { MembershipChange } from '../src/space-membership';
import { createSpaceMembership } from '../src/space-membership';

test('deliverWaiting keeps an in-flight change in waiting until apply resolves', async () => {
  const membership = createSpaceMembership();
  membership.join('bob');
  const startedSecond = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<boolean>();
  const started: string[] = [];

  const delivering = membership.deliverWaiting(async (change) => {
    started.push(change.id);
    if (change.id !== 'change-2') return true;
    startedSecond.resolve();
    return gate.promise;
  });

  await startedSecond.promise;
  expect(started).toEqual(['change-1', 'change-2']);
  expect(membership.waiting().map(({ id }) => id)).toEqual(['change-2']);
  expect(membership.delivered().map(({ id }) => id)).toEqual(['change-1']);

  gate.resolve(true);
  await delivering;
  expect(membership.waiting()).toEqual([]);
  expect(membership.delivered().map(({ id }) => id)).toEqual([
    'change-1',
    'change-2',
  ]);
});

test('deliverWaiting keeps a change waiting when apply reports failure and retries it later', async () => {
  const membership = createSpaceMembership();
  membership.join('bob');

  await membership.deliverWaiting(async (change) => change.id !== 'change-2');
  expect(membership.waiting().map(({ id }) => id)).toEqual(['change-2']);

  const retried: string[] = [];
  await membership.deliverWaiting(async (change) => {
    retried.push(change.id);
    return true;
  });
  expect(retried).toEqual(['change-2']);
  expect(membership.waiting()).toEqual([]);
});

test('deliverWaiting serializes concurrent deliveries in order without overlapping apply calls', async () => {
  const membership = createSpaceMembership();
  membership.join('bob');
  const ids: readonly string[] = ['change-1', 'change-2', 'change-3'];
  const started = new Map(ids.map((id) => [id, Promise.withResolvers<void>()]));
  const gates = new Map(
    ids.map((id) => [id, Promise.withResolvers<boolean>()])
  );
  const active: string[] = [];
  const applied: string[] = [];

  const apply = async (change: MembershipChange): Promise<boolean> => {
    expect(active).toEqual([]);
    active.push(change.id);
    started.get(change.id)?.resolve();
    const ok = await (gates.get(change.id)?.promise ?? Promise.resolve(true));
    active.pop();
    applied.push(change.id);
    return ok;
  };

  const first = membership.deliverWaiting(apply);
  membership.remove('bob');
  const second = membership.deliverWaiting(apply);
  let secondSettled = false;
  void second.then(() => {
    secondSettled = true;
  });

  for (const id of ids) {
    await started.get(id)?.promise;
    expect(secondSettled).toBe(false);
    gates.get(id)?.resolve(true);
  }

  await Promise.all([first, second]);
  expect(secondSettled).toBe(true);
  expect(applied).toEqual([...ids]);
  expect(membership.waiting()).toEqual([]);
});
