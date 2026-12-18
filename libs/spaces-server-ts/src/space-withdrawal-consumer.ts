import { spaceRoomTopic } from '@libs/spaces-shared-ts/space-room-topic';
import { ApplySpaceMembership } from '@libs/spaces-shared-ts/space-service-command';
import {
  spaceRoomFounded,
  spaceRoomJoined,
  spaceRoomMembershipChanged,
} from '@libs/spaces-shared-ts/space-withdrawal';
import {
  defineOutboxPassOn,
  type OutboxConsumerRegistry,
} from '@pkgs/outbox-shared-ts/define-consumer';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import type { SpaceBlockRelation } from './space-restrictions';
import { refreshSpaceRestrictions } from './space-restrictions';

type Membership = ReturnType<typeof spaceRoomMembershipChanged>['payload'];

export function registerSpaceWithdrawal(
  registry: OutboxConsumerRegistry,
  rooms: RoomServicePort,
  relation: SpaceBlockRelation | null = null
): void {
  const apply = async (tx: SqlTx, payload: Membership) => {
    const command = [
      spaceRoomTopic(payload.spaceId),
      `space-membership:${payload.id}`,
      ApplySpaceMembership({
        memberId: payload.memberId,
        change: payload.change,
        ...(payload.by === undefined ? {} : { by: payload.by }),
      }),
    ] as const;
    if (payload.change !== 'joined') {
      await rooms.sendAndDisconnect(
        ...command,
        payload.change === 'stopped' || payload.change === 'ended'
          ? null
          : payload.memberId
      );
      return;
    }
    const sent = await rooms.send(...command);
    if (relation !== null)
      await refreshSpaceRestrictions({
        tx,
        rooms,
        relation,
        spaceId: payload.spaceId,
        commandId: `space-restrictions:${payload.id}`,
        sent,
      });
  };
  registry.register({
    id: 'spaces-room-founding',
    delivery: 'unshared',
    on: spaceRoomFounded,
    handler: (ctx, founded) => apply(ctx.tx, { ...founded, change: 'joined' }),
  });
  registry.register(
    defineOutboxPassOn({
      id: 'spaces-room-join',
      on: spaceRoomJoined,
      passOn: (ctx, joined) => apply(ctx.db, { ...joined, change: 'joined' }),
    })
  );
  registry.register(
    defineOutboxPassOn({
      id: 'spaces-room-membership',
      on: spaceRoomMembershipChanged,
      passOn: (ctx, change) => apply(ctx.db, change),
    })
  );
}
