import {
  SpaceMembersRoomAttr,
  spaceRestrictionPairs,
  spaceSeatMemberIds,
} from '@libs/spaces-shared-ts/space-members-messages';
import { spaceRoomTopic } from '@libs/spaces-shared-ts/space-room-topic';
import { ApplySpaceRestrictions } from '@libs/spaces-shared-ts/space-service-command';
import type { MessageTag } from '@pkgs/message-shared-ts/message';
import {
  defineOutboxPassOn,
  type OutboxConsumerRegistry,
} from '@pkgs/outbox-shared-ts/define-consumer';
import type {
  RoomServicePort,
  RoomServiceReceipt,
} from '@pkgs/room-root-shared-ts/room-service';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';

export type SpaceBlockRelation = {
  readonly blocks: (
    tx: SqlTx,
    people: readonly string[]
  ) => Promise<readonly (readonly [string, string])[]>;
  readonly changed: MessageTag<{
    readonly blockerId: string;
    readonly blockedId: string;
  }>;
};

const MOST_LOOKS = 5;

export async function refreshSpaceRestrictions(args: {
  readonly tx: SqlTx;
  readonly rooms: RoomServicePort;
  readonly relation: SpaceBlockRelation;
  readonly spaceId: string;
  readonly commandId: string;
  readonly sent?: RoomServiceReceipt;
}): Promise<void> {
  const topic = spaceRoomTopic(args.spaceId);
  let state =
    args.sent?.ok === true ? args.sent.state : await args.rooms.read(topic);
  for (let look = 0; look < MOST_LOOKS; look += 1) {
    const seated = spaceSeatMemberIds(state);
    const blocks =
      seated.length < 2 ? [] : await args.relation.blocks(args.tx, seated);
    const pairs = spaceRestrictionPairs(blocks);
    const current = SpaceMembersRoomAttr.restrictions.from(state);
    if (JSON.stringify(pairs) === JSON.stringify(current)) return;
    const receipt = await args.rooms.send(
      topic,
      look === 0 ? args.commandId : `${args.commandId}:${String(look)}`,
      ApplySpaceRestrictions({ blocks })
    );
    if (!receipt.ok) return;
    state = receipt.state;
  }
}

async function liveSpacesOf(
  tx: SqlTx,
  people: readonly string[]
): Promise<readonly string[]> {
  const [first = '', second = ''] = people;
  const rows = await tx.query(sql<{ readonly id: string }>`
    WITH live_spaces AS (
      SELECT s.id
      FROM spaces s
      WHERE s.host_member_id IN (${first}, ${second})
        AND s.deleted_at IS NULL
        AND s.stopped_at IS NULL
        AND s.ended_at IS NULL
      UNION
      SELECT s.id
      FROM spaces s
      WHERE s.host_account_id IN (${first}, ${second})
        AND s.deleted_at IS NULL
        AND s.stopped_at IS NULL
        AND s.ended_at IS NULL
      UNION
      SELECT s.id
      FROM spaces_users u
      INNER JOIN spaces s ON s.id = u.space_id
      WHERE u.user_id IN (${first}, ${second})
        AND u.deleted_at IS NULL
        AND s.deleted_at IS NULL
        AND s.stopped_at IS NULL
        AND s.ended_at IS NULL
    )
    SELECT live_spaces.id
    FROM live_spaces
    ORDER BY live_spaces.id
  `);
  return rows.map((row) => row.id);
}

export function registerSpaceRestrictions(
  registry: OutboxConsumerRegistry,
  rooms: RoomServicePort,
  relation: SpaceBlockRelation
): void {
  registry.register(
    defineOutboxPassOn({
      id: 'spaces-room-restrictions',
      on: relation.changed,
      passOn: async (ctx, payload) => {
        const people = [payload.blockerId, payload.blockedId];
        const spaces = await liveSpacesOf(ctx.db, people);
        await Promise.all(
          spaces.map((spaceId) =>
            refreshSpaceRestrictions({
              tx: ctx.db,
              rooms,
              relation,
              spaceId,
              commandId:
                ctx.eventId === undefined
                  ? `space-restrictions:${ctx.createId()}`
                  : `space-restrictions:${ctx.eventId}:${spaceId}`,
            })
          )
        );
      },
    })
  );
}
