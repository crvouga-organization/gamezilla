import type { JsonValue } from '@pkgs/harness-root-shared-ts/json';
import sql, { type Sql } from '@pkgs/sql-root-shared-ts/sql';

import type { SyncHarness } from './scenario-system';

function rows<T extends Record<string, unknown>>(
  s: SyncHarness,
  _label: string,
  nodeId: string,
  statement: Sql<T>
): Promise<T[]> {
  return new Promise<T[]>((resolve) => {
    const db =
      nodeId === 'server' ? s.server.db : (s.clients.get(nodeId)?.db ?? null);
    if (db === null) {
      resolve([]);
      return;
    }
    resolve(db.query(statement));
  });
}

export type LiveNoteRow = {
  readonly body: string;
  readonly title: string;
  readonly ownerId: string;
  readonly deletedAt: string | null;
};

export async function liveNote(
  s: SyncHarness,
  nodeId: string,
  id: string
): Promise<LiveNoteRow | null> {
  const found = await rows<LiveNoteRow>(
    s,
    'liveNote',
    nodeId,
    sql<LiveNoteRow>`
      SELECT body, title, owner_id AS "ownerId", deleted_at AS "deletedAt"
      FROM notes
      WHERE id = ${id}
    `
  );
  return found[0] ?? null;
}

export type NoteRow = {
  readonly id: string;
  readonly folderId: string | null;
  readonly title: string;
  readonly body: string;
  readonly ownerId: string;
};

type FolderRow = {
  readonly id: string;
  readonly title: string;
  readonly ownerId: string;
};

export function liveNotes(s: SyncHarness, nodeId: string): Promise<NoteRow[]> {
  return new Promise<NoteRow[]>((resolve) => {
    resolve(
      rows<NoteRow>(
        s,
        'liveNotes',
        nodeId,
        sql<NoteRow>`
      SELECT id, folder_id AS "folderId", title, body, owner_id AS "ownerId"
      FROM notes
      WHERE deleted_at IS NULL
      ORDER BY id ASC
    `
      )
    );
  });
}

export function liveFolders(
  s: SyncHarness,
  nodeId: string
): Promise<FolderRow[]> {
  return new Promise<FolderRow[]>((resolve) => {
    resolve(
      rows<FolderRow>(
        s,
        'liveFolders',
        nodeId,
        sql<FolderRow>`
      SELECT id, title, owner_id AS "ownerId"
      FROM folders
      WHERE deleted_at IS NULL
      ORDER BY id ASC
    `
      )
    );
  });
}

export function noteColor(
  s: SyncHarness,
  nodeId: string,
  id: string
): Promise<{ readonly color: string | null }[]> {
  return new Promise<{ readonly color: string | null }[]>((resolve) => {
    resolve(
      rows<{ readonly color: string | null }>(
        s,
        `noteColor:${id}`,
        nodeId,
        sql<{ color: string | null }>`
      SELECT color FROM notes WHERE id = ${id} AND deleted_at IS NULL
    `
      )
    );
  });
}

export function hasTopic(topic: string) {
  return (value: JsonValue): boolean =>
    Array.isArray(value) && value.includes(topic);
}

export function lacksTopic(topic: string) {
  return (value: JsonValue): boolean =>
    Array.isArray(value) && !value.includes(topic);
}

export async function noteBodies(
  s: SyncHarness,
  nodeIds: readonly string[]
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const nodeId of nodeIds) {
    for (const note of await liveNotes(s, nodeId)) {
      out[`${nodeId}/${note.id}`] = note.body;
    }
  }
  return out;
}

export function goesBack(): ((seen: Record<string, string>) => boolean) & {
  readonly changes: () => number;
  readonly wentBack: () => string | null;
} {
  const history = new Map<string, string[]>();
  let moves = 0;
  let back: string | null = null;
  const pred = (seen: Record<string, string>): boolean => {
    for (const [key, body] of Object.entries(seen)) {
      const shown = history.get(key) ?? [];
      const last = shown[shown.length - 1];
      if (last === body) continue;
      if (shown.includes(body)) {
        back = `${key} went back from "${String(last)}" to "${body}"`;
        return true;
      }
      if (last !== undefined) moves += 1;
      history.set(key, [...shown, body]);
    }
    return false;
  };
  return Object.assign(pred, { changes: () => moves, wentBack: () => back });
}
