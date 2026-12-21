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

export function readLiveNotes(db: SqlClient): Promise<readonly LiveNote[]> {
  return new Promise<readonly LiveNote[]>((resolve) => {
    resolve(
      db.query(sql<LiveNote>`
    SELECT id, folder_id, title, body, owner_id
    FROM notes
    WHERE deleted_at IS NULL
    ORDER BY id ASC
  `)
    );
  });
}

export function readLiveFolders(db: SqlClient): Promise<readonly LiveFolder[]> {
  return new Promise<readonly LiveFolder[]>((resolve) => {
    resolve(
      db.query(sql<LiveFolder>`
    SELECT id, title, owner_id
    FROM folders
    WHERE deleted_at IS NULL
    ORDER BY id ASC
  `)
    );
  });
}
