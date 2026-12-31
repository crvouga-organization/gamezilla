import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { spaceUserEntityId } from '@product/space-membership-shared/participation-ids';

export type SeatNow = {
  readonly isMember: boolean;
  readonly revision: number;
};

export function memberSeatRevision(departures: number): number {
  return 2 * departures + 1;
}

export async function membershipNow(
  db: Pick<SqlTx, 'query'>,
  { spaceId, memberId }: { readonly spaceId: string; readonly memberId: string }
): Promise<SeatNow> {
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
  return {
    isMember,
    revision: isMember ? memberSeatRevision(departures) : 2 * departures,
  };
}
