import sql, { type Sql } from '@pkgs/sql-root-shared-ts/sql';

export function contactRestricted(subject: Sql, since: string) {
  return sql`(EXISTS (
 SELECT 1 FROM friends_reports AS restriction WHERE restriction.subject_id=${subject}
 AND restriction.decision='restrict' AND restriction.reviewed_at > ${since}
) OR EXISTS (
 SELECT 1 FROM friends_reports AS r
 INNER JOIN profile AS reporter ON reporter.id = r.reporter_id
 WHERE r.subject_id = ${subject} AND r.decision IS NULL AND r.created_at > ${since}
 AND reporter.created_at < ${since} AND reporter.deleted_at IS NULL
 AND COALESCE(reporter.account_kind, '') <> 'synthetic'
 GROUP BY r.subject_id HAVING COUNT(DISTINCT r.reporter_id) >= 3
))`;
}
