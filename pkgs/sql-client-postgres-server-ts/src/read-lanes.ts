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

type Lane = {
  client: SqlClient | null;
  inFlight: number;
  opening: boolean;
};

type ReadyLane = Lane & { client: SqlClient };

type Read = (lane: ReadyLane) => void;

type Pool = {
  readonly lanes: Lane[];
  readonly waiting: Read[];
  readonly connections: number;
  unanswered: number;
};

type ReadLanesArgs = {
  readonly primary: PostgresSqlClient;
  readonly openLane: () => Promise<SqlClient>;
  readonly connections: number;
  readonly openingLanes?: readonly Promise<SqlClient>[];
};

function readsPerLane(pool: Pool): number {
  const stillOpening = pool.lanes.some((lane) => lane.opening);
  const notAllRequested = pool.lanes.length < pool.connections;
  return stillOpening || notAllRequested ? 1 : Number.POSITIVE_INFINITY;
}

function hasRoom(lane: Lane, cap: number): lane is ReadyLane {
  return lane.client !== null && lane.inFlight < cap;
}

function freestLane(pool: Pool): ReadyLane | undefined {
  const cap = readsPerLane(pool);
  let best: ReadyLane | undefined;
  for (const lane of pool.lanes) {
    if (!hasRoom(lane, cap)) continue;
    if (best === undefined || lane.inFlight < best.inFlight) best = lane;
  }
  return best;
}

function dispatch(pool: Pool): void {
  const { waiting } = pool;
  for (let left = waiting.length; left > 0; left -= 1) {
    const lane = freestLane(pool);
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
  openLane: () => Promise<SqlClient>
): Promise<void> {
  const lane: Lane = { client: null, inFlight: 0, opening: true };
  pool.lanes.push(lane);
  try {
    lane.client = await openLane();
  } catch {
    return;
  } finally {
    lane.opening = false;
    dispatch(pool);
  }
}

function createLanes(args: ReadLanesArgs) {
  const { primary, openLane, connections } = args;
  const first: ReadyLane = { client: primary, inFlight: 0, opening: false };
  const pool: Pool = {
    lanes: [first],
    waiting: [],
    connections,
    unanswered: 0,
  };
  const opening = (args.openingLanes ?? []).map((lane) =>
    openInto(pool, () => lane)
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
        pool.unanswered > pool.lanes.length &&
        pool.lanes.length < connections
      )
        opening.push(openInto(pool, openLane));
      dispatch(pool);
    });

  const sendWaitingToFirst = (): void => {
    for (const send of pool.waiting.splice(0)) send(first);
  };

  const disconnect = async (): Promise<void> => {
    sendWaitingToFirst();
    await Promise.all(opening);
    await Promise.all(pool.lanes.map((lane) => lane.client?.disconnect()));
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
