import sql, { type Sql } from '@platform/sql-shared/sql';

export function contactRestricted(subject: Sql, since: string) {
  return sql`(EXISTS (
 SELECT 1 FROM friends_reports AS restriction WHERE restriction.subject_id=${subject}
 AND restriction.decision='restrict' AND restriction.reviewed_at > ${since}
))`;
}
