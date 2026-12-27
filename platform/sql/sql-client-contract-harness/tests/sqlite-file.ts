import { mkdtemp, readdir, rmdir, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';

export async function withSqliteFile(
  run: (path: string) => Promise<void>
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'sqlite-replay-'));
  try {
    await run(join(dir, 'database.sqlite'));
  } finally {
    for (const file of await readdir(dir)) await unlink(join(dir, file));
    await rmdir(dir);
  }
}

export async function withConnection<T>(
  path: string,
  run: (client: SqlClient) => Promise<T>
): Promise<T> {
  const client = SqlClientImplBunSqlite.open(path);
  try {
    await client.connect();
    return await run(client);
  } finally {
    await client.disconnect();
  }
}
