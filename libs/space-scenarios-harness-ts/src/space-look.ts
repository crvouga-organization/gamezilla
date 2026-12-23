import type { RoomServerApp } from '@libs/spaces-harness-ts/in-process-room-node';
import { MemberLeft } from '@libs/spaces-shared-ts/space-log-messages';
import {
  SpaceMembersRoomAttr,
  spaceSeatMemberIds,
} from '@libs/spaces-shared-ts/space-members-messages';
import {
  spaceRoomFounded,
  spaceRoomJoined,
  spaceRoomMembershipChanged,
} from '@libs/spaces-shared-ts/space-withdrawal';
import type { RoomState } from '@pkgs/room-root-shared-ts/types';
import sql, { join } from '@pkgs/sql-root-shared-ts/sql';
import type { SpaceDatabase } from './space-database';
import type { SpaceDoor } from './space-door';
import { PEOPLE, SPACE_ID, SPACE_TOPIC } from './space-people';
import type { SpacePhones } from './space-phones';
import type { Place } from './space-record';

export type SpaceScene = {
  readonly db: SpaceDatabase;
  readonly node: RoomServerApp;
  readonly phones: SpacePhones;
  readonly door: Pick<SpaceDoor, 'cameInAsMembers'>;
};

export type SpaceLook = {
  readonly undelivered: ReadonlySet<string>;
  readonly stored: Readonly<Record<string, Place>>;
  readonly storedAsStopped: boolean;
  readonly seated: readonly string[];
  readonly host: string | null;
  readonly stopped: boolean;
  readonly connected: readonly string[];
  readonly connectedAsMembers: readonly string[];
  readonly departuresTold: Readonly<Record<string, number>>;
};

const MEMBERSHIP_NEWS: readonly string[] = [
  spaceRoomFounded.type,
  spaceRoomJoined.type,
  spaceRoomMembershipChanged.type,
];

type MemberRow = {
  readonly user_id: string;
  readonly joined: boolean | number;
  readonly deleted_at: string | null;
};

function placeIn(rows: readonly MemberRow[], person: string) {
  const row = rows.find((one) => one.user_id === person);
  if (row === undefined || row.deleted_at !== null) return 'out';
  return row.joined ? 'in' : 'listed';
}

export async function undeliveredSaves({
  db,
}: Pick<SpaceScene, 'db'>): Promise<ReadonlySet<string>> {
  const rows = await db.query(sql<{ causation_id: string }>`
    SELECT DISTINCT outbox_events.causation_id FROM outbox_events
    LEFT JOIN outbox_deliveries
      ON outbox_deliveries.event_id = outbox_events.id
    WHERE outbox_deliveries.processed_at IS NULL
      AND outbox_events.type IN (${join(MEMBERSHIP_NEWS)})
  `);
  return new Set(rows.map((row) => row.causation_id));
}

export function roomState({ node }: Pick<SpaceScene, 'node'>): RoomState {
  return node.inspect(SPACE_TOPIC)?.committedState ?? {};
}

function departuresToldIn({ node }: SpaceScene): Record<string, number> {
  const told: Record<string, number> = {};
  for (const { event } of node.exportTopic(SPACE_TOPIC)?.entries ?? [])
    if (MemberLeft.is(event)) {
      const { memberId } = event.payload;
      told[memberId] = (told[memberId] ?? 0) + 1;
    }
  return told;
}

export async function lookAt(scene: SpaceScene): Promise<SpaceLook> {
  const { db, phones, door } = scene;
  const undelivered = await undeliveredSaves(scene);
  const rows = await db.query(sql<MemberRow>`
    SELECT user_id, joined, deleted_at FROM spaces_users
    WHERE space_id = ${SPACE_ID}
  `);
  const [space] = await db.query(sql<{ stopped_at: string | null }>`
    SELECT stopped_at FROM spaces WHERE id = ${SPACE_ID}
  `);
  const state = roomState(scene);
  const connected = PEOPLE.filter(phones.isConnected);
  return {
    undelivered,
    stored: Object.fromEntries(
      PEOPLE.map((person) => [person, placeIn(rows, person)])
    ),
    storedAsStopped: space?.stopped_at != null,
    seated: spaceSeatMemberIds(state),
    host: SpaceMembersRoomAttr.hostMemberId.from(state),
    stopped: SpaceMembersRoomAttr.stopped.from(state),
    connected,
    connectedAsMembers: connected.filter((person) =>
      door.cameInAsMembers.has(person)
    ),
    departuresTold: departuresToldIn(scene),
  };
}
