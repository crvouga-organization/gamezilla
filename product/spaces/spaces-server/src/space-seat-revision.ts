import { spaceUserEntityId } from '@libs/spaces-shared-ts/participation-ids';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';

export type SeatNow = {
  readonly isMember: boolean;
  readonly revision: number;
};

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
  return { isMember, revision: 2 * departures + (isMember ? 1 : 0) };
}
