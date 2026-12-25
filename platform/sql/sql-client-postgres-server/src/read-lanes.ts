import type {
  PostgresSqlClient,
  SqlClient,
} from '@pkgs/sql-client-root-shared-ts/interface';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';

const READ_HEAD = /^\s*(select|with)\b/i;
const LOCKS_OR_WRITES =
  /\b(insert|update|delete|merge|for\s+(key\s+)?share|nextval|setval|set_config|pg_(try_)?advisory\w*)\b/i;

function isPlainRead(statement: string): boolean {
  return READ_HEAD.test(statement) && !LOCKS_OR_WRITES.test(statement);
}

const READS_PER_LANE = 1;

type Lane = {
  client: SqlClient | null;
  inFlight: number;
};

type ReadyLane = Lane & { client: SqlClient };

type Read = (lane: ReadyLane) => void;

type Pool = {
  readonly lanes: Lane[];
  readonly waiting: Read[];
  unanswered: number;
};

type ReadLanesArgs = {
  readonly primary: PostgresSqlClient;
  readonly openLane: () => Promise<SqlClient>;
  readonly connections: number;
  readonly openingLanes?: readonly Promise<SqlClient>[];
  readonly onDisconnect?: () => Promise<void>;
};

function hasRoom(lane: Lane): lane is ReadyLane {
  return lane.client !== null && lane.inFlight < READS_PER_LANE;
}

function dispatch({ lanes, waiting }: Pool): void {
  for (let left = waiting.length; left > 0; left -= 1) {
    const lane = lanes.find(hasRoom);
    if (lane === undefined) return;
    waiting.shift()?.(lane);
  }
}

function readOn<T extends Record<string, unknown>>(
  pool: Pool,
  query: Sql<T>,
  settle: {
    readonly resolve: (rows: T[]) => void;
    readonly reject: (error: unknown) => void;
  }
): Read {
  return (lane) => {
    const answered = (): void => {
      lane.inFlight -= 1;
      pool.unanswered -= 1;
      dispatch(pool);
    };
    lane.inFlight += 1;
    lane.client.query(query).then(
      (rows) => {
        answered();
        settle.resolve(rows);
      },
      (error: unknown) => {
        answered();
        settle.reject(error);
      }
    );
  };
}

async function openInto(
  pool: Pool,
  openLane: () => Promise<SqlClient>,
  isClosed: () => boolean
): Promise<void> {
  const lane: Lane = { client: null, inFlight: 0 };
  pool.lanes.push(lane);
  let client: SqlClient;
  try {
    client = await openLane();
  } catch {
    return;
  }
  if (isClosed()) {
    await client.disconnect().catch(() => undefined);
    return;
  }
  lane.client = client;
  dispatch(pool);
}

function createLanes(args: ReadLanesArgs) {
  const { primary, openLane, connections, onDisconnect } = args;
  const first: ReadyLane = { client: primary, inFlight: 0 };
  const pool: Pool = { lanes: [first], waiting: [], unanswered: 0 };
  let closed = false;
  const isClosed = (): boolean => closed;
  const opening = (args.openingLanes ?? []).map((lane) =>
    openInto(pool, () => lane, isClosed)
  );

  const read = <T extends Record<string, unknown>>(
    query: Sql<T>,
    behindWrite: boolean
  ): Promise<T[]> =>
    new Promise((resolve, reject) => {
      pool.unanswered += 1;
      const send = readOn(pool, query, { resolve, reject });
      if (behindWrite) {
        send(first);
        return;
      }
      pool.waiting.push(send);
      if (
        !closed &&
        pool.unanswered > pool.lanes.length &&
        pool.lanes.length < connections
      )
        opening.push(openInto(pool, openLane, isClosed));
      dispatch(pool);
    });

  const sendWaitingToFirst = (): void => {
    for (const send of pool.waiting.splice(0)) send(first);
  };

  const disconnect = async (): Promise<void> => {
    closed = true;
    sendWaitingToFirst();
    const readyDisconnects = pool.lanes.map((lane) => {
      const client = lane.client;
      lane.client = null;
      return client?.disconnect();
    });
    const pendingOpens = Promise.all(opening).then(() =>
      Promise.all(
        pool.lanes.map((lane) => {
          const client = lane.client;
          lane.client = null;
          return client?.disconnect();
        })
      )
    );
    await Promise.all([...readyDisconnects, pendingOpens, onDisconnect?.()]);
  };

  return { read, sendWaitingToFirst, disconnect };
}

export function withReadLanes(args: ReadLanesArgs): PostgresSqlClient {
  const { primary } = args;
  const lanes = createLanes(args);
  let pendingWrites = 0;

  const ordered = async <T>(work: () => Promise<T>): Promise<T> => {
    lanes.sendWaitingToFirst();
    pendingWrites += 1;
    try {
      return await work();
    } finally {
      pendingWrites -= 1;
    }
  };

  return {
    dbScope: primary.dbScope,
    connect: () => primary.connect(),
    disconnect: lanes.disconnect,
    query: <T extends Record<string, unknown>>(query: Sql<T>) => {
      if (!isPlainRead(query.sql)) return ordered(() => primary.query(query));
      return lanes.read(query, pendingWrites > 0);
    },
    run: (query) => ordered(() => primary.run(query)),
    transaction: (fn, mode) => ordered(() => primary.transaction(fn, mode)),
    prepare: <T extends Record<string, unknown>>(query: Sql<T>) => {
      const statement = primary.prepare(query);
      return {
        query: (params) => ordered(() => statement.query(params)),
        run: (params) => ordered(() => statement.run(params)),
      };
    },
  };
}
