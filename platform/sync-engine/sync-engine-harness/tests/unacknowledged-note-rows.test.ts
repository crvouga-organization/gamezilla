import { expect, test } from 'bun:test';
import { exampleSystem } from '@platform/sync-engine-harness/example-app-system';
import {
  createSpace,
  joinSpace,
  setSpaceNote,
} from '@platform/sync-engine-harness/membership-mutations';
import { SPACE_MEMBERSHIP_SESSION } from '@platform/sync-engine-harness/membership-query';
import { hasTopic, liveNotes } from '@platform/sync-engine-harness/reads';
import {
  addClient,
  mutate,
} from '@platform/sync-engine-harness/regression-actions';
import {
  crash,
  httpFault,
  restart,
} from '@platform/sync-engine-harness/regression-random-faults-actions';
import { subscribedTopics } from '@platform/sync-engine-harness/sync-observations';
import { roomTopic } from '@platform/sync-engine-harness/topics';

for (const interrupted of [false, true]) {
  test(`a lost mutation response keeps one note row per replica${interrupted ? ' across immediate restart' : ''}`, async () => {
    await using s = await exampleSystem.run({
      seed: 1,
      args: { clientCount: 0 },
    });
    for (const actor of ['alice', 'bob']) {
      await s.apply(addClient, {
        id: actor,
        actorId: actor,
        sessionQuery: SPACE_MEMBERSHIP_SESSION,
      });
    }
    await s.apply(mutate, 'alice', createSpace, { id: 'Trip', title: 'Trip' });
    await s.until((h) => subscribedTopics(h, 'alice'), {
      maxMs: 15_000,
      pred: hasTopic(roomTopic('Trip')),
    });
    await s.apply(mutate, 'bob', joinSpace, { spaceId: 'Trip' });
    await s.until((h) => subscribedTopics(h, 'bob'), {
      maxMs: 15_000,
      pred: hasTopic(roomTopic('Trip')),
    });
    await s.apply(httpFault, 'alice', { kind: 'dropMutationsResponse' });
    await s.apply(mutate, 'alice', setSpaceNote, {
      id: 'Groceries',
      spaceId: 'Trip',
      title: 'Groceries',
      body: 'milk',
    });
    if (interrupted) {
      await s.apply(crash, 'alice');
      await s.apply(restart, 'alice', { preserveLocalDb: true });
    }
    for (const node of ['alice', 'bob']) {
      const rows = await s.until((h) => liveNotes(h, node), {
        maxMs: 15_000,
        pred: (found) => found.some((row) => row.id === 'Groceries'),
      });
      expect(rows.filter((row) => row.title === 'Groceries')).toEqual([
        expect.objectContaining({ id: 'Groceries', body: 'milk' }),
      ]);
    }
  });
}
