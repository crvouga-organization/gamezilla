import { EventEmitter } from 'node:events';
import { Duplex } from 'node:stream';
import type { StoredIndex } from '@platform/db-schema-harness/probe-statements';
import { POSTGRES_INDEXES } from '@platform/db-schema-harness/probe-statements';
import { openPgClientWithReadLanes } from '@platform/sql-client-postgres-server/connect';
import type { PostgresSqlClient } from '@platform/sql-client-shared/interface';
import { PostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import type { Sql } from '@platform/sql-shared/sql';
import {
  createFaultSlot,
  type FaultRecorder,
} from '@platform/test-runtime-shared/fault-sites';
import { waitQuiescence } from '@platform/test-runtime-shared/idle';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { Database } from 'emulates/postgres';
import type {
  DuplexLike,
  ServerLog,
  WireServer,
} from 'emulates/postgres/transport';
import { openWireServer } from 'emulates/postgres/transport';

const DIRECT_URL = 'postgres://postgres@database.memory/postgres';
const POOLER_URL = 'postgres://postgres@database-pooler.memory/postgres';
const TERMINATE = Buffer.from('X\x00\x00\x00\x04');

type LinkState = {
  readonly heard: EventEmitter;
  readonly sent: Uint8Array[];
  isOpen: boolean;
  bursts: number;
};

type PostgresLink = {
  readonly socket: Duplex;
  readonly cut: () => void;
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
  schedule: Schedule,
  cutBeforeBurst?: (after: number) => boolean
): PostgresLink {
  const state: LinkState = {
    heard: new EventEmitter(),
    sent: [],
    isOpen: true,
    bursts: 0,
  };
  const close = (): void => {
    if (!state.isOpen) return;
    state.isOpen = false;
    state.heard.emit('close');
    if (!socket.destroyed) socket.destroy();
  };
  const arrive = (): void => {
    if (
      state.isOpen &&
      state.sent.some((bytes) => !TERMINATE.equals(bytes)) &&
      cutBeforeBurst?.(state.bursts++)
    )
      close();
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
    isOpen: () => state.isOpen,
  };
}

type PostgresConnection = {
  readonly hasOpenLink: () => boolean;
  readonly client: Promise<PostgresSqlClient>;
  readonly isOpen: () => boolean;
  readonly cut: () => void;
};

type HowToConnect = {
  readonly name: string;
  readonly cutBeforeBurst?: (after: number) => boolean;
  readonly pooled: boolean;
  readonly connections: number;
  readonly connectionOf: (connection: PostgresSqlClient) => PostgresSqlClient;
};

function connectOver(
  {
    newLink,
    scope,
  }: {
    readonly newLink: (how: HowToConnect) => PostgresLink;
    readonly scope: PostgresDbScope;
  },
  how: HowToConnect
): PostgresConnection {
  const { name, pooled, connections, connectionOf } = how;
  const links: PostgresLink[] = [];
  const clientOptions = {
    application_name: name,
    pipeline: true,
    stream: () => {
      const link = newLink(how);
      links.push(link);
      return link.socket;
    },
  };
  const opened = openPgClientWithReadLanes({
    connectionString: pooled ? POOLER_URL : DIRECT_URL,
    dbScope: scope,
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
    hasOpenLink: () => links.some((link) => link.isOpen()),
    isOpen: () => links.every((link) => link.isOpen()),
    cut: () => {
      for (const link of links) link.cut();
    },
  };
}

export type PostgresCluster = {
  readonly connect: (how: HowToConnect) => PostgresConnection;
  readonly committed: <Row extends Record<string, unknown>>(
    query: Sql<Row>
  ) => Row[];
  readonly indexes: () => readonly StoredIndex[];
  readonly loseNextCommitAnswerOf: (name: string | null) => void;
  readonly refuseNextCommit: (enabled?: boolean) => void;
  readonly interruptNextIndexBuild: (enabled?: boolean) => void;
  readonly calm: () => void;
  readonly restart: () => void;
  readonly close: () => Promise<void>;
};

export function databaseWith(statements: readonly string[]): Database {
  const database = new Database();
  for (const statement of statements) database.exec(statement);
  return database;
}

type CommitObserver = (
  name: string,
  result: 'committed' | 'lost' | 'refused'
) => void;

const ERROR_RESPONSE = 0x45;
const COMMIT_COMPLETE = Buffer.from('C\x00\x00\x00\x0bCOMMIT\x00');

function observeCommits(
  server: WireServer,
  stream: DuplexLike,
  name: string,
  observe: CommitObserver
): DuplexLike {
  return {
    ...stream,
    write(bytes) {
      if (COMMIT_COMPLETE.equals(bytes)) observe(name, 'committed');
      else if (
        bytes[0] === ERROR_RESPONSE &&
        server.faultState().failCommit === undefined
      )
        observe(name, 'refused');
      return stream.write(bytes);
    },
    destroy() {
      const { dropCommitAck, lastDroppedCommitAck } = server.faultState();
      if (!dropCommitAck && lastDroppedCommitAck?.applicationName === name)
        observe(name, 'lost');
      stream.destroy();
    },
  };
}

function buildObservation(observeBuild?: (interrupted: boolean) => void) {
  return observeBuild
    ? {
        onLog: ({ sql, status }: ServerLog) => {
          if (
            /^CREATE (?:UNIQUE )?INDEX CONCURRENTLY\b/i.test(sql) &&
            (status === 'ok' || status === '57014')
          )
            observeBuild(status === '57014');
        },
      }
    : {};
}

function cancelRule(
  server: WireServer,
  rule: 'failConcurrentIndexBuild' | 'dropCommitAck' | 'failCommit'
) {
  const { [rule]: _removed, ...others } = server.faultState();
  server.clearFaults();
  server.fault(others);
}

function clusterRules(live: {
  readonly server: WireServer;
}): Pick<
  PostgresCluster,
  | 'loseNextCommitAnswerOf'
  | 'refuseNextCommit'
  | 'interruptNextIndexBuild'
  | 'calm'
> {
  return {
    loseNextCommitAnswerOf: (applicationName) =>
      applicationName === null
        ? cancelRule(live.server, 'dropCommitAck')
        : live.server.fault({ dropCommitAck: { applicationName } }),
    refuseNextCommit: (enabled = true) =>
      enabled
        ? live.server.fault({ failCommit: '40001' })
        : cancelRule(live.server, 'failCommit'),
    interruptNextIndexBuild: (enabled = true) =>
      enabled
        ? live.server.fault({ failConcurrentIndexBuild: '57014' })
        : cancelRule(live.server, 'failConcurrentIndexBuild'),
    calm: () => live.server.clearFaults(),
  };
}

export function createPostgresCluster(
  database: Database,
  schedule: Schedule,
  observe?: CommitObserver,
  observeBuild?: (interrupted: boolean) => void
): PostgresCluster {
  const options = buildObservation(observeBuild);
  const scope = new PostgresDbScope('public');
  const live = {
    server: openWireServer({ auth: 'trust', database, ...options }),
  };
  const everyLink = new Set<PostgresLink>();
  const newLink = ({ name, cutBeforeBurst }: HowToConnect): PostgresLink => {
    const { server } = live;
    const link = linkTo(
      (stream) => {
        void server.accept(
          observe ? observeCommits(server, stream, name, observe) : stream
        );
      },
      schedule,
      cutBeforeBurst
    );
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
    connect: (how) => connectOver({ newLink, scope }, how),
    committed,
    indexes: () => committed(POSTGRES_INDEXES),
    ...clusterRules(live),
    restart: () => {
      const image = live.server.snapshot();
      cutAll();
      live.server = openWireServer({
        auth: 'trust',
        database: image,
        ...options,
      });
    },
    close: async () => {
      cutAll();
      await live.server.close();
    },
  };
}

const refusal = { action: 'commitIsRefused', phase: 'before-commit' } as const;
const loss = (caller: number) => ({
  action: 'commitAnswerIsLost',
  phase: 'before-ack' as const,
  args: [caller],
});

export function createCommitFaults(
  recorder: FaultRecorder,
  cluster: PostgresCluster,
  nameOf: (caller: number) => string
) {
  const refuse = createFaultSlot<true>(recorder);
  const lose = createFaultSlot<number>(recorder);
  let refusalRule: ReturnType<typeof refuse.take> = null;
  let lossRule: ReturnType<typeof lose.take> = null;

  function advanceRefusal() {
    refusalRule = refuse.take();
    if (refusalRule) cluster.refuseNextCommit();
  }
  function advanceLoss() {
    lossRule = lose.take();
    if (lossRule) cluster.loseNextCommitAnswerOf(nameOf(lossRule.value));
  }

  return {
    refuseNextCommit(at = 1) {
      if (refusalRule && at > 1) cluster.refuseNextCommit(false);
      refuse.expect(true, refusal, at);
      advanceRefusal();
    },
    loseNextCommitAnswerOf(caller: number, at = 1) {
      if (lossRule && at > 1) cluster.loseNextCommitAnswerOf(null);
      lose.expect(caller, loss(caller), at);
      advanceLoss();
    },
    observe(caller: number, result: 'committed' | 'lost' | 'refused') {
      if (result === 'refused') {
        refusalRule?.fire();
        refusalRule = null;
        return;
      }
      if (result === 'lost') {
        if (lossRule?.value !== caller) return;
        lossRule.fire();
        lossRule = null;
      }
      if (refuse.pending()) advanceRefusal();
      else if (!refusalRule) refuse.offer('commit', [refusal]);
      if (lose.pending() === caller) advanceLoss();
      else if (result === 'committed' && !lossRule && lose.pending() === null)
        lose.offer(nameOf(caller), [loss(caller)]);
    },
    calm() {
      refuse.calm();
      lose.calm();
      refusalRule = null;
      lossRule = null;
      cluster.calm();
    },
  };
}
