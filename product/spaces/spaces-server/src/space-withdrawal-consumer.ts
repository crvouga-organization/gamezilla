import {
  defineOutboxPassOn,
  type OutboxConsumerRegistry,
} from '@platform/outbox-shared/define-consumer';
import type { OutboxPrepareCtx } from '@platform/outbox-shared/types';
import { putRoomAway } from '@platform/room-server/kept-rooms';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { spaceRoomTopic } from '@product/spaces-shared/space-room-topic';
import { ApplySpaceMembership } from '@product/spaces-shared/space-service-command';
import {
  spaceRoomFounded,
  spaceRoomJoined,
  spaceRoomMembershipChanged,
} from '@product/spaces-shared/space-withdrawal';
import type { SpaceBlockRelation } from './space-restrictions';
import { refreshSpaceRestrictions } from './space-restrictions';
import { memberSeatRevision, membershipNow } from './space-seat-revision';
import { createSpacesKeptRoomStore } from './spaces-kept-rooms';

type Membership = ReturnType<typeof spaceRoomMembershipChanged>['payload'];

const FOUNDING_REVISION = memberSeatRevision(0);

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

async function close(
  rooms: RoomServicePort,
  ctx: OutboxPrepareCtx,
  payload: Membership
) {
  const { objectStore: files } = ctx;
  const [topic, ...lastCommand] = roomCommand(payload);
  const told = await rooms.sendAndDisconnect(topic, ...lastCommand, null, {
    mayBegin: false,
  });
  if (files === undefined || !told.ok) return;
  const { state } = told;
  if (!SpaceMembersRoomAttr.stopped.from(state)) return;
  const kept = createSpacesKeptRoomStore(ctx.db, ctx.clock, ctx.createId);
  return {
    afterCommit: () =>
      putRoomAway({ rooms, files, kept, topic, state, lastCommand }),
  };
}

export function registerSpaceWithdrawal(
  registry: OutboxConsumerRegistry,
  rooms: RoomServicePort,
  relation: SpaceBlockRelation | null = null
): void {
  const apply = async (tx: SqlTx, payload: Membership, revision?: number) => {
    const command = roomCommand(payload, revision);
    if (payload.change !== 'joined') {
      await rooms.sendAndDisconnect(...command, payload.memberId);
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
    const { isMember, revision } = await membershipNow(tx, payload);
    if (isMember === (payload.change === 'joined'))
      await apply(tx, payload, revision);
  };
  registry.register(
    defineOutboxPassOn({
      id: 'spaces-room-founding',
      delivery: 'unshared',
      on: spaceRoomFounded,
      passOn: (ctx, founded) =>
        apply(ctx.db, { ...founded, change: 'joined' }, FOUNDING_REVISION),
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
      passOn: (ctx, change) =>
        concernsEverybody(change)
          ? close(rooms, ctx, change)
          : applyIfStillTrue(ctx.db, change),
    })
  );
}
