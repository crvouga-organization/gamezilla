import { expect, test } from 'bun:test';
import { SYNC_ENGINE_WRITE_REJECTIONS } from '@platform/sync-engine-shared/tables';
import {
  defineTopicMap,
  withFrameworkTopicMap,
} from '@platform/sync-engine-shared/topic-map';

const ALICE = {
  actorId: 'alice',
  deviceId: 'phone',
  accountId: 'alice',
  isAnon: false,
};

test('a refused write is announced to the person who made it', () => {
  const entry = withFrameworkTopicMap()?.[SYNC_ENGINE_WRITE_REJECTIONS];
  expect(entry?.topics({}, ALICE)).toEqual(['user:alice']);
});

test("an app's own topics are kept beside the framework's", () => {
  const notes = { topics: () => ['space:lobby'] as const };
  const map = withFrameworkTopicMap(defineTopicMap({ notes }));
  expect(map?.['notes']?.topics({}, ALICE)).toEqual(['space:lobby']);
  expect(map?.[SYNC_ENGINE_WRITE_REJECTIONS]).toBeDefined();
});
