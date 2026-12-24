import { spaceRoomTopic } from '@product/spaces-shared/space-room-topic';
import { ApplySpaceMembership } from '@product/spaces-shared/space-service-command';
import {
  spaceRoomFounded,
  spaceRoomJoined,
  spaceRoomMembershipChanged,
} from '@product/spaces-shared/space-withdrawal';
import {
  defineOutboxPassOn,
  type OutboxConsumerRegistry,
} from '@platform/outbox-shared/define-consumer';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import type { SpaceBlockRelation } from './space-restrictions';
import { refreshSpaceRestrictions } from './space-restrictions';
import { membershipNow } from './space-seat-revision';

type Membership = ReturnType<typeof spaceRoomMembershipChanged>['payload'];

function concernsEverybody({ change }: Membership): boolean {
  return change === 'stopped' || change === 'ended';
}

function roomCommand(payload: Membership, revision?: number) {
  return [
    spaceRoomTopic(payload.spaceId),
    `space-membership:${payload.id}`,
    ApplySpaceMembership({
      memberId: payload.memberId,
      change: payload.change,
      ...(revision === undefined ? {} : { revision }),
      ...(payload.by === undefined ? {} : { by: payload.by }),
    }),
  ] as const;
}

export function registerSpaceWithdrawal(
  registry: OutboxConsumerRegistry,
  rooms: RoomServicePort,
  relation: SpaceBlockRelation | null = null
): void {
  const apply = async (tx: SqlTx, payload: Membership, revision?: number) => {
    const command = roomCommand(payload, revision);
    if (payload.change !== 'joined') {
      await rooms.sendAndDisconnect(
        ...command,
        concernsEverybody(payload) ? null : payload.memberId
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
  const applyIfStillTrue = async (tx: SqlTx, payload: Membership) => {
    if (concernsEverybody(payload)) return apply(tx, payload);
    const { isMember, revision } = await membershipNow(tx, payload);
    if (isMember === (payload.change === 'joined'))
      await apply(tx, payload, revision);
  };
  registry.register(
    defineOutboxPassOn({
      id: 'spaces-room-founding',
      delivery: 'unshared',
      on: spaceRoomFounded,
      passOn: (ctx, founded) => apply(ctx.db, { ...founded, change: 'joined' }),
    })
  );
  registry.register(
    defineOutboxPassOn({
      id: 'spaces-room-join',
      on: spaceRoomJoined,
      passOn: (ctx, joined) =>
        applyIfStillTrue(ctx.db, { ...joined, change: 'joined' }),
    })
  );
  registry.register(
    defineOutboxPassOn({
      id: 'spaces-room-membership',
      on: spaceRoomMembershipChanged,
      passOn: (ctx, change) => applyIfStillTrue(ctx.db, change),
    })
  );
}
