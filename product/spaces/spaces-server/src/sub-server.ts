import type { RoomServicePort } from '@platform/room-shared/room-service';
import { defineSubServer } from '@product/app-module-shared/server';
import { roomTopic } from '@product/spaces-shared/space-room-topic';
import { SPACE_TELEMETRY } from '@product/spaces-shared/telemetry';
import { MySpaceIdsLoader } from './load-my-space-ids-sql';
import { createOnlineSpaceHostsRunner } from './online-space-hosts-runner';
import { createRecommendedSpacesRunner } from './recommended-spaces-runner';
import { spaceFollowers } from './space-followers';
import { spaceInviteNoticeConsumer } from './space-invite-notice';
import type { SpaceBlockRelation } from './space-restrictions';
import { registerSpaceRestrictions } from './space-restrictions';
import { tellRoomOfAdmittedSeat } from './space-room-admitted';
import { spaceRoomEnded } from './space-room-ended';
import { spaceRoomGrants } from './space-room-grants';
import { spaceThemeRunner } from './space-theme-runner';
import { registerSpaceWithdrawal } from './space-withdrawal-consumer';

export {
  prefetchSpaceMemberships,
  serverSpaceByLink,
} from './prefetch-space-memberships';

export function createSpacesServer(
  rooms: RoomServicePort,
  blocks: SpaceBlockRelation | null = null
) {
  return defineSubServer({
    telemetryEvents: SPACE_TELEMETRY,
    name: 'spaces',
    queryRunners: [
      createRecommendedSpacesRunner(rooms),
      createOnlineSpaceHostsRunner(rooms),
      spaceThemeRunner,
    ],
    pubsubTopics: async (ctx) => {
      const spaceIds = await new MySpaceIdsLoader(ctx.db).load(ctx.actorId);
      return spaceIds.map((id) => roomTopic(id));
    },
    topicFollowers: spaceFollowers,
    roomGrants: spaceRoomGrants,
    roomAdmitted: tellRoomOfAdmittedSeat(rooms),
    roomEnded: spaceRoomEnded,
    registerOutbox: (registry) => {
      registerSpaceWithdrawal(registry, rooms, blocks);
      registry.register(spaceInviteNoticeConsumer);
      if (blocks !== null) registerSpaceRestrictions(registry, rooms, blocks);
    },
  });
}
