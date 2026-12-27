import type { Sql } from '@platform/sql-shared/sql';
import sql from '@platform/sql-shared/sql';

export type HostedCountRow = { readonly hosted: number | string };

export function liveHostedSpacesCountSql(args: {
  readonly memberId: string;
  readonly exceptSpaceId: string | null;
}): Sql<HostedCountRow> {
  return sql<HostedCountRow>`
    SELECT COUNT(*) AS hosted
    FROM (
      SELECT spaces.id AS id
      FROM spaces
      WHERE spaces.stopped_at IS NULL
        AND spaces.ended_at IS NULL
        AND spaces.deleted_at IS NULL
        AND spaces.host_member_id = ${args.memberId}
        AND spaces.id <> ${args.exceptSpaceId ?? ''}
      UNION
      SELECT spaces.id AS id
      FROM spaces
      WHERE spaces.stopped_at IS NULL
        AND spaces.ended_at IS NULL
        AND spaces.deleted_at IS NULL
        AND spaces.host_account_id = ${args.memberId}
        AND spaces.id <> ${args.exceptSpaceId ?? ''}
    )
  `;
}
