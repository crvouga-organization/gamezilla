import { assignUniqueUsernameIfEmpty } from '@libs/profile-shared-ts/assign-unique-username';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type {
  ContentRules,
  MutationDb,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import type { ReportRow } from './report-queue-query';
import type { reportEvidence } from './report-target';

export function violatesPolicy(
  item: Awaited<ReturnType<typeof reportEvidence>>,
  rules: ContentRules
) {
  const kind =
    item.kind === 'profile'
      ? 'username'
      : item.kind === 'space'
        ? 'spaceTitle'
        : 'puzzleTitle';
  return (
    (!!item.label && !rules.checkWrite(kind, item.label).allowed) ||
    (item.kind === 'puzzle' &&
      !!item.detail &&
      !rules.checkWrite('puzzleDescription', item.detail).allowed)
  );
}

export async function removeItem(
  tx: MutationDb,
  row: Pick<ReportRow, 'subject_id' | 'target_kind' | 'target_id' | 'evidence'>,
  now: string,
  rules: ContentRules
) {
  const owner = row.subject_id;
  const id = row.target_id;
  if (row.target_kind === 'space') {
    await tx.run(
      sql`UPDATE spaces SET title=NULL WHERE id=${id} AND host_account_id=${owner} AND title=${row.evidence}`
    );
  } else if (row.target_kind === 'puzzle') {
    await tx.run(
      sql`UPDATE puzzle_content_documents SET status='withdrawn' WHERE published_revision_id=${id} AND owner_id=${owner}`
    );
    await tx.run(
      sql`UPDATE puzzle_content_publications SET status='withdrawn' WHERE published_revision_id=${id} AND owner_id=${owner}`
    );
  } else {
    const changed = await tx.run(
      sql`UPDATE profile SET username='',username_norm=NULL,avatar_config=NULL,username_changed_at=${now} WHERE id=${owner} AND username=${row.evidence}`
    );
    if (changed.changes === 1)
      await assignUniqueUsernameIfEmpty(tx, owner, rules);
  }
}
