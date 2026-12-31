import { expect, test } from 'bun:test';
import { allocateTopicPushSeqs } from '@platform/sync-engine-server/allocate-topic-push-seq';
import { readTopicPositions } from '@platform/sync-engine-server/topic-positions';
import { changesTo } from '@platform/sync-engine-shared/owner-changes';
import { fixture, stamp } from './app-recovery-fixture';

// regression: a-restored-copy-stays-hidden-from-open-apps
test('a restore raises every number, so an app that knew the replaced rows asks again', async () => {
  await using f = await fixture();
  await f.recovery.save('checkpoint');
  const topics = ['user:alice', 'system:client_config', 'user:nobody'];
  const [alice = '', config = ''] = topics;
  await allocateTopicPushSeqs(
    f.db,
    changesTo([alice, config], ['client_config']),
    () => Date.parse(stamp)
  );
  const before = await readTopicPositions(f.db, topics);
  expect(before).toEqual({
    'user:alice': '1',
    'system:client_config': '1',
    'user:nobody': '0',
  });
  f.events.failOnWrite = 1;
  await expect(f.recovery.recover('checkpoint')).rejects.toThrow(
    'interrupted restore'
  );
  expect(await readTopicPositions(f.db, topics)).toEqual(before);
  delete f.events.failOnWrite;
  await f.recovery.recover('checkpoint');
  expect(await readTopicPositions(f.db, topics)).toEqual({
    'user:alice': '2',
    'system:client_config': '2',
    'user:nobody': '0',
  });
});
