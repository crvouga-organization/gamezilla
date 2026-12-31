import { Database } from 'bun:sqlite';
import type {
  PreparedStatement,
  SqlClient,
} from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import type { Life } from './life';
import { whileAlive } from './life';

export type Disk = { file: Database };

export type StoredRow = Readonly<Record<string, unknown>>;

export type StoredRows = ReadonlyMap<string, readonly StoredRow[]>;

export const newDisk = (): Disk => ({ file: new Database(':memory:') });

export function leaveDisk({ file }: Disk): void {
  if (file.inTransaction) file.run('ROLLBACK');
}

export function rowsOn({ file }: Disk): StoredRows {
  const tables = file
    .query<{ name: string }, []>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`
    )
    .all();
  return new Map(
    tables.map(({ name }) => [
      name,
      file.query<StoredRow, []>(`SELECT * FROM "${name}"`).all(),
    ])
  );
}

function statementsOf<T extends Record<string, unknown>>(
  life: Life,
  statement: PreparedStatement<T>
): PreparedStatement<T> {
  return {
    query: (params) => whileAlive(life, () => statement.query(params)),
    run: (params) => whileAlive(life, () => statement.run(params)),
  };
}

type Mortals = { readonly of: (client: () => SqlClient) => SqlClient };

function mortalClients(life: Life): Mortals {
  const mortals: Mortals = {
    of: (client) => ({
      connect: () => whileAlive(life, () => client().connect()),
      disconnect: () => Promise.resolve(),
      query: (query) => whileAlive(life, () => client().query(query)),
      run: (query) => whileAlive(life, () => client().run(query)),
      prepare: (query) => statementsOf(life, client().prepare(query)),
      transaction: (work, mode) =>
        whileAlive(life, () =>
          client().transaction((tx) => work(mortals.of(() => tx)), mode)
        ),
    }),
  };
  return mortals;
}

export type DeviceDatabase = SqlClient & {
  readonly resetDatabase: () => Promise<void>;
};

export async function openDisk(
  disk: Disk,
  life: Life
): Promise<DeviceDatabase> {
  const open = { client: new SqlClientImplBunSqlite(disk.file) };
  const database = mortalClients(life).of(() => open.client);
  await database.connect();
  return {
    ...database,
    resetDatabase: async () => {
      disk.file = new Database(':memory:');
      open.client = new SqlClientImplBunSqlite(disk.file);
      await database.connect();
    },
  };
}
