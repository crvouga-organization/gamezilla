import { expect, test } from 'bun:test';
import { OpfsSahPoolBackend } from '@pkgs/sql-client-sqlite-web-client-ts/opfs-sah-pool-backend';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { installMemoryOpfs } from './opfs-in-memory';

const DATABASE = 'user_740c685e6cc0';
const FILE = `/${DATABASE}.sqlite3`;

test('a database left in write-ahead logging keeps its rows and goes back to a journal every release can open', async () => {
  const opfs = await installMemoryOpfs();
  try {
    const pool = await opfs.sqlite3.installOpfsSAHPoolVfs({
      name: `sahpool-${DATABASE}`,
      directory: `/sqlite-web/${DATABASE}`,
    });
    const newer = new pool.OpfsSAHPoolDb(FILE);
    newer.exec(
      'PRAGMA locking_mode=EXCLUSIVE; PRAGMA journal_mode=WAL; CREATE TABLE moves(n); INSERT INTO moves VALUES(7)'
    );
    newer.close();

    const backend = new OpfsSahPoolBackend(opfs.sqlite3);
    const { db } = await backend.open(DATABASE);
    expect(await db.query(sql<{ n: number }>`SELECT n FROM moves`)).toEqual([
      { n: 7 },
    ]);
    await db.disconnect();

    await pool.unpauseVfs();
    const older = new pool.OpfsSAHPoolDb(FILE);
    older.exec('PRAGMA journal_mode=PERSIST; PRAGMA synchronous=NORMAL');
    expect(older.selectValue('SELECT n FROM moves')).toBe(7);
    older.close();
    pool.pauseVfs();
  } finally {
    opfs.uninstall();
  }
});
