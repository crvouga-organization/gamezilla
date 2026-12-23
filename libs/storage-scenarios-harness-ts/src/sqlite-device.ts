import { waitQuiescence } from '@pkgs/harness-root-shared-ts/idle';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { Schedule } from './postgres-cluster';

export const LOCKED =
  'a transaction that never ends keeps everybody away from the database';

export type Prepare = (client: SqlClient) => Promise<void>;

type SqliteDevice = {
  readonly current: () => {
    readonly client: Promise<SqlClient>;
    readonly isOn: () => boolean;
  };
  readonly committed: <T>(
    read: (client: SqlClient) => Promise<T>
  ) => Promise<T>;
  readonly isLocked: () => Promise<boolean>;
  readonly failStatement: (at: number) => void;
  readonly calm: () => void;
  readonly restart: () => Promise<void>;
  readonly close: () => Promise<void>;
};

type Issue = <T>(run: () => Promise<T>) => Promise<T>;

function oneAfterAnother(before: () => Promise<void>): {
  readonly issue: Issue;
  readonly untilIdle: () => Promise<void>;
} {
  const line = { tail: Promise.resolve() };
  return {
    issue: (run) => {
      const turn = line.tail.then(before).then(run);
      line.tail = turn.then(
        () => undefined,
        () => undefined
      );
      return turn;
    },
    untilIdle: () => line.tail,
  };
}

function pacedStatements(client: SqlClient, issue: Issue): SqlClient {
  const paced: SqlClient = {
    connect: () => client.connect(),
    disconnect: () => client.disconnect(),
    query: (query) => issue(() => client.query(query)),
    run: (query) => issue(() => client.run(query)),
    prepare: (query) => {
      const statement = client.prepare(query);
      return {
        query: (values) => issue(() => statement.query(values)),
        run: (values) => issue(() => statement.run(values)),
      };
    },
    transaction: (body) => body(paced),
  };
  return paced;
}

function pacedDevice(
  client: SqlClient,
  before: () => Promise<void>
): SqlClient {
  const { issue } = oneAfterAnother(before);
  return {
    ...pacedStatements(client, async (run) => {
      await issue(() => Promise.resolve());
      return run();
    }),
    transaction: (body, mode) =>
      client.transaction(async (tx) => {
        const inside = oneAfterAnother(before);
        try {
          return await body(pacedStatements(tx, inside.issue));
        } finally {
          await inside.untilIdle();
        }
      }, mode),
  };
}

async function openStorage(
  prepare: Prepare
): Promise<SqlClientImplEmulatesSqlite> {
  const client = SqlClientImplEmulatesSqlite.open();
  await client.connect();
  await prepare(client);
  return client;
}

type Boot = {
  readonly power: { on: boolean };
  readonly stored: Promise<SqlClientImplEmulatesSqlite>;
  readonly client: Promise<SqlClient>;
};

type Hardware = {
  readonly schedule: Schedule;
  readonly trouble: { failIn: number };
};

function bootFrom(
  { schedule, trouble }: Hardware,
  stored: Boot['stored']
): Boot {
  const power = { on: true };
  const takeTurn = async (): Promise<void> => {
    await new Promise<void>(schedule);
    if (!power.on) throw new Error('the device was switched off');
    if (trouble.failIn === 0) return;
    trouble.failIn -= 1;
    if (trouble.failIn === 0)
      throw Object.assign(new Error('disk I/O error'), {
        code: 'SQLITE_IOERR',
      });
  };
  const client = stored.then((opened) => pacedDevice(opened, takeTurn));
  return { power, stored, client };
}

const isAlive = sql<{ alive: number }>`SELECT 1 AS alive`;

async function leftAfterCrash({
  stored,
}: Boot): Promise<SqlClientImplEmulatesSqlite> {
  const client = await stored;
  await client.query(isAlive);
  return client;
}

function isStuck({ stored }: Boot): Promise<boolean> {
  return Promise.race([
    stored.then((client) => client.query(isAlive)).then(() => false),
    waitQuiescence().then(() => true),
  ]);
}

export function createSqliteDevice(
  prepare: Prepare,
  schedule: Schedule
): SqliteDevice {
  const trouble = { failIn: 0 };
  const hardware = { schedule, trouble };
  const live = { boot: bootFrom(hardware, openStorage(prepare)) };
  return {
    current: () => {
      const { client, power } = live.boot;
      return { client, isOn: () => power.on };
    },
    committed: async (read) => read(await live.boot.stored),
    isLocked: () => isStuck(live.boot),
    failStatement: (at) => {
      trouble.failIn = at;
    },
    calm: () => {
      trouble.failIn = 0;
    },
    restart: async () => {
      const crashed = live.boot;
      crashed.power.on = false;
      live.boot = bootFrom(hardware, leftAfterCrash(crashed));
      await live.boot.stored;
    },
    close: async () => {
      if (!(await isStuck(live.boot)))
        await (await live.boot.stored).disconnect();
    },
  };
}
