import { EventEmitter } from 'node:events';
import { Duplex } from 'node:stream';
import type { StoredIndex } from '@pkgs/db-schema-root-harness-ts/probe-statements';
import { POSTGRES_INDEXES } from '@pkgs/db-schema-root-harness-ts/probe-statements';
import { waitQuiescence } from '@pkgs/harness-root-shared-ts/idle';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import { openPgClientWithReadLanes } from '@pkgs/sql-client-postgres-server-ts/connect';
import type { PostgresSqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { PostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import { Database } from 'emulates/postgres';
import type { DuplexLike } from 'emulates/postgres/transport';
import { openWireServer } from 'emulates/postgres/transport';

const DIRECT_URL = 'postgres://postgres@database.memory/postgres';
const POOLER_URL = 'postgres://postgres@database-pooler.memory/postgres';
const SCOPE = new PostgresDbScope('public');

type LinkState = {
  readonly heard: EventEmitter;
  readonly sent: Uint8Array[];
  isOpen: boolean;
  left: number;
};

type PostgresLink = {
  readonly socket: Duplex;
  readonly cut: () => void;
  readonly cutAfter: (bursts: number) => void;
  readonly isOpen: () => boolean;
};

export type Schedule = (task: () => void) => void;

export function scheduleOn({ scheduler }: Session): Schedule {
  return (task) => {
    scheduler.schedule(() => {
      task();
      return waitQuiescence();
    });
  };
}

function clientSocket(
  { sent }: LinkState,
  schedule: Schedule,
  { arrive, close }: { readonly arrive: () => void; readonly close: () => void }
) {
  const socket = Object.assign(
    new Duplex({
      read: () => undefined,
      write: (bytes: Uint8Array, _encoding, done) => {
        sent.push(bytes);
        if (sent.length === 1) schedule(arrive);
        done();
      },
      final: (done) => {
        schedule(() => {
          arrive();
          close();
        });
        done();
      },
      destroy: (error, done) => {
        close();
        done(error);
      },
    }),
    {
      connect: () => {
        schedule(() => socket.emit('connect'));
        return socket;
      },
      setNoDelay: () => socket,
      setKeepAlive: () => socket,
    }
  );
  return socket;
}

function linkTo(
  accept: (serverSide: DuplexLike) => void,
  schedule: Schedule
): PostgresLink {
  const state: LinkState = {
    heard: new EventEmitter(),
    sent: [],
    isOpen: true,
    left: Number.POSITIVE_INFINITY,
  };
  const close = (): void => {
    if (!state.isOpen) return;
    state.isOpen = false;
    state.heard.emit('close');
    if (!socket.destroyed) socket.destroy();
  };
  const arrive = (): void => {
    state.left -= 1;
    if (state.left < 0) close();
    for (const bytes of state.sent.splice(0))
      if (state.isOpen) state.heard.emit('data', bytes);
  };
  const socket = clientSocket(state, schedule, { arrive, close });
  accept({
    on: (event, listener) =>
      state.heard.on(event, (...heard) => {
        Reflect.apply(listener, undefined, heard);
      }),
    write: (bytes) => state.isOpen && socket.push(bytes),
    end: () => {
      if (state.isOpen) socket.push(null);
      close();
    },
    destroy: close,
  });
  return {
    socket,
    cut: close,
    cutAfter: (bursts) => {
      state.left = bursts;
    },
    isOpen: () => state.isOpen,
  };
}

type PostgresConnection = {
  readonly client: Promise<PostgresSqlClient>;
  readonly isOpen: () => boolean;
  readonly cut: () => void;
  readonly cutAfter: (bursts: number) => void;
};

type HowToConnect = {
  readonly name: string;
  readonly pooled: boolean;
  readonly connections: number;
  readonly connectionOf: (connection: PostgresSqlClient) => PostgresSqlClient;
};

function connectOver(
  newLink: () => PostgresLink,
  { name, pooled, connections, connectionOf }: HowToConnect
): PostgresConnection {
  const links: PostgresLink[] = [];
  const clientOptions = {
    application_name: name,
    pipeline: true,
    stream: () => {
      const link = newLink();
      links.push(link);
      return link.socket;
    },
  };
  const opened = openPgClientWithReadLanes({
    connectionString: pooled ? POOLER_URL : DIRECT_URL,
    dbScope: SCOPE,
    skipDefaultPublicPin: !pooled,
    clientOptions,
    connections,
    observeConnection: async (open) => {
      const { client, sqlClient } = await open();
      return { client, sqlClient: connectionOf(sqlClient) };
    },
  });
  return {
    client: opened.then(({ sqlClient }) => sqlClient),
    isOpen: () => links.every((link) => link.isOpen()),
    cut: () => {
      for (const link of links) link.cut();
    },
    cutAfter: (bursts) => {
      for (const link of links) link.cutAfter(bursts);
    },
  };
}

export type PostgresCluster = {
  readonly connect: (how: HowToConnect) => PostgresConnection;
  readonly committed: <Row extends Record<string, unknown>>(
    query: Sql<Row>
  ) => Row[];
  readonly indexes: () => readonly StoredIndex[];
  readonly loseNextCommitAnswerOf: (name: string) => void;
  readonly refuseNextCommit: () => void;
  readonly interruptNextIndexBuild: () => void;
  readonly calm: () => void;
  readonly restart: () => void;
  readonly close: () => Promise<void>;
};

export function databaseWith(statements: readonly string[]): Database {
  const database = new Database();
  for (const statement of statements) database.exec(statement);
  return database;
}

export function createPostgresCluster(
  database: Database,
  schedule: Schedule
): PostgresCluster {
  const live = { server: openWireServer({ auth: 'trust', database }) };
  const everyLink = new Set<PostgresLink>();
  const newLink = (): PostgresLink => {
    const link = linkTo((serverSide) => {
      void live.server.accept(serverSide);
    }, schedule);
    everyLink.add(link);
    return link;
  };
  const cutAll = (): void => {
    for (const link of everyLink) link.cut();
    everyLink.clear();
  };
  const committed: PostgresCluster['committed'] = (query) =>
    live.server.database.query(query.sql);
  return {
    connect: (how) => connectOver(newLink, how),
    committed,
    indexes: () => committed(POSTGRES_INDEXES),
    loseNextCommitAnswerOf: (applicationName) =>
      live.server.fault({ dropCommitAck: { applicationName } }),
    refuseNextCommit: () => live.server.fault({ failCommit: '40001' }),
    interruptNextIndexBuild: () =>
      live.server.fault({ failConcurrentIndexBuild: '57014' }),
    calm: () => live.server.clearFaults(),
    restart: () => {
      const image = live.server.snapshot();
      cutAll();
      live.server = openWireServer({ auth: 'trust', database: image });
    },
    close: async () => {
      cutAll();
      await live.server.close();
    },
  };
}
