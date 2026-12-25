import { describe, test } from 'bun:test';
import { exampleSystem } from '@platform/sync-engine-harness/example-app-system';
import { expectInSync } from '@platform/sync-engine-harness/expect-in-sync';
import { deleteNote, setNote } from '@platform/sync-engine-harness/mutations';
import { liveNote } from '@platform/sync-engine-harness/reads';
import {
  addClient,
  connect,
  disconnect,
  mutate,
} from '@platform/sync-engine-harness/regression-actions';
import { untilExample } from '@platform/sync-engine-harness/until';

describe('framework invariant check sees only committed verdicts', () => {
  // regression: invariant-dirty-read
  test('refused replay of a queued delete does not trip rejected-not-pending', async () => {
    await using s = await exampleSystem.run({
      seed: 7101,
      args: { clientCount: 0 },
    });
    await s.apply(addClient, 'alice');
    await s.apply(addClient, 'bob');

    await s.apply(disconnect, 'alice');
    await s.apply(mutate, 'alice', setNote, { id: 'n0', body: 'x' });
    await s.apply(mutate, 'alice', deleteNote, { id: 'n2' });
    await s.apply(mutate, 'alice', deleteNote, { id: 'n0' });
    await s.apply(mutate, 'bob', setNote, { id: 'n2', body: 'x' });
    await s.apply(mutate, 'bob', setNote, { id: 'n0', body: 'x' });
    await untilExample(s, (x) => liveNote(x, 'server', 'n2'), {
      pred: (v) => v !== null,
    });
    await untilExample(s, (x) => liveNote(x, 'server', 'n0'), {
      pred: (v) => v !== null,
    });

    await s.apply(connect, 'alice');
    await expectInSync(s);
  });
});
