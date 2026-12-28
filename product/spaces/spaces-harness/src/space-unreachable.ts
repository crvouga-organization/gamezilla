import sql from '@platform/sql-shared/sql';
import { Handles } from '@product/test-ids-shared/handles';
import { partition } from '@product/test-world-harness/actions';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { caps } from '@product/test-world-harness/observations';
import { HARNESS_ROOM_HOST_ID } from '@product/test-world-harness/server-nodes';

function spaceIdOf(link: string): string {
  const id = link.slice('/space/'.length);
  if (!link.startsWith('/space/') || id.length === 0) {
    throw new Error(`not a space link: ${link}`);
  }
  return id;
}

export const forgetSpace = scenarioAction({
  name: 'forgetSpace',
  act: async (s, link: string) => {
    const spaceId = spaceIdOf(link);
    const db = s.harness.serverSql.sqlClient;
    await db.run(
      sql`DELETE FROM spaces_open_sessions WHERE spaces_open_sessions.space_id = ${spaceId}`
    );
    await db.run(
      sql`DELETE FROM spaces_users WHERE spaces_users.space_id = ${spaceId}`
    );
    await db.run(sql`DELETE FROM spaces WHERE spaces.id = ${spaceId}`);
  },
});

export const tryReachingSpaceAgain = scenarioAction({
  name: 'tryReachingSpaceAgain',
  act: async (s, actorId: string) => {
    const ui = await actorUi(s, actorId);
    await ui.get(Handles.spaceUnreachableRetry).tap();
  },
});

export const cutRoomConnection = scenarioAction({
  name: 'cutRoomConnection',
  enabled: (s) => caps(s).includes('partition'),
  act: (s, actorId: string) => {
    s.harness.partition(HARNESS_ROOM_HOST_ID, actorId);
  },
});

export const restoreRoomConnection = scenarioAction({
  name: 'restoreRoomConnection',
  enabled: (s) => caps(s).includes('partition'),
  act: (s, actorId: string) => {
    s.harness.heal(HARNESS_ROOM_HOST_ID, actorId);
  },
});

export const failSpaceAnswers = scenarioAction({
  name: 'failSpaceAnswers',
  enabled: (s) => caps(s).includes('partition'),
  act: async (s, actorId: string) => {
    await Promise.resolve(partition.act(s, `${actorId}:events`));
    s.harness.loadBalancer.requests.set(actorId, 'POST', '/api/query', 'fail');
  },
});

export const failSpaceUploads = scenarioAction({
  name: 'failSpaceUploads',
  act: (s, actorId: string) => {
    s.harness.loadBalancer.requests.set(
      actorId,
      'POST',
      '/api/mutations',
      'fail'
    );
  },
});

export const restoreSpaceUploads = scenarioAction({
  name: 'restoreSpaceUploads',
  act: (s, actorId: string) => {
    s.harness.loadBalancer.requests.set(
      actorId,
      'POST',
      '/api/mutations',
      null
    );
  },
});
