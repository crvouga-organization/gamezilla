import { spaceUserEntityId } from '@libs/spaces-shared-ts/participation-ids';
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
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { SpaceBlockRelation } from './space-restrictions';
import { refreshSpaceRestrictions } from './space-restrictions';

type Membership = ReturnType<typeof spaceRoomMembershipChanged>['payload'];

function concernsEverybody({ change }: Membership): boolean {
  return change === 'stopped' || change === 'ended';
}

async function membershipNow(
  db: SqlTx,
  { spaceId, memberId }: Membership
): Promise<{ readonly isMember: boolean; readonly revision: number }> {
  const [row] = await db.query(sql<{
    readonly departures: number;
    readonly is_member: boolean | number;
  }>`
    SELECT participation_revision AS departures,
      deleted_at IS NULL AND joined = ${true} AS is_member
    FROM spaces_users
    WHERE id = ${spaceUserEntityId(spaceId, memberId)}
    LIMIT 1
  `);
  const isMember = Boolean(row?.is_member);
  const departures = row?.departures ?? 0;
  return { isMember, revision: 2 * departures + (isMember ? 1 : 0) };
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
