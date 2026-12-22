import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';

export type LiveNote = {
  readonly id: string;
  readonly folder_id: string | null;
  readonly title: string;
  readonly body: string;
  readonly owner_id: string;
};

export type LiveFolder = {
  readonly id: string;
  readonly title: string;
  readonly owner_id: string;
};

export async function readLiveNotes(
  db: SqlClient
): Promise<readonly LiveNote[]> {
  return db.query(sql<LiveNote>`
    SELECT id, folder_id, title, body, owner_id
    FROM notes
    WHERE deleted_at IS NULL
    ORDER BY id ASC
  `);
}

export async function readLiveFolders(
  db: SqlClient
): Promise<readonly LiveFolder[]> {
  return db.query(sql<LiveFolder>`
    SELECT id, title, owner_id
    FROM folders
    WHERE deleted_at IS NULL
    ORDER BY id ASC
  `);
}
