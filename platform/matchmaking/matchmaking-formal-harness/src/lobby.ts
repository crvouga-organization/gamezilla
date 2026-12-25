import { assert } from '@platform/assert-shared/singleton';
import type { MatchmakingHarnessBackend } from '@platform/matchmaking-harness/api';
import {
  exampleAppSchema,
  NameAttr,
  RatingAttr,
  ratingWithin,
} from '@platform/matchmaking-harness/attrs';
import { openHarnessStore } from '@platform/matchmaking-harness/store';
import type { JoinInput } from '@platform/matchmaking-shared/types';
import type { MatchmakingImplSqlOptions } from '@platform/matchmaking-sql-server/matchmaking';
import { MatchmakingImplSql } from '@platform/matchmaking-sql-server/matchmaking';
import {
  getUnderlyingSqlClient,
  SqlClientImplAgnostic,
} from '@platform/sql-client-shared/impl-agnostic';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { ClientWrap } from './client-wrap';
import { createGamesTable } from './lobby-rows';

export const ENGINES: readonly MatchmakingHarnessBackend[] = [
  'sqlite',
  'postgres-live',
];

const WINDOW = 50;

export const PEOPLE = ['alice', 'bob', 'carol', 'dave'] as const;
export type Person = (typeof PEOPLE)[number];

const RATING: Readonly<Record<Person, number>> = {
  alice: 1000,
  bob: 1040,
  carol: 1200,
  dave: 1010,
};

export const BLOCKED: readonly [Person, Person] = ['alice', 'dave'];

export function compatible(a: Person, b: Person): boolean {
  const blocked =
    (a === BLOCKED[0] && b === BLOCKED[1]) ||
    (a === BLOCKED[1] && b === BLOCKED[0]);
  return a !== b && !blocked && Math.abs(RATING[a] - RATING[b]) <= WINDOW;
}

export function joinInput(person: Person, requestId: string): JoinInput {
  return {
    ownerId: person,
    requestId,
    data: { ...NameAttr(person), ...RatingAttr(RATING[person]) },
    formulas: [ratingWithin(WINDOW)],
  };
}

export type Lobby = {
  readonly store: SqlClient;
  readonly replicas: readonly MatchmakingImplSql[];
  readonly close: () => Promise<void>;
};

export type LobbyOptions = {
  readonly replicas: number;
  readonly wrap?: ClientWrap;
  readonly restrictionsFor?: MatchmakingImplSqlOptions['restrictionsFor'];
  readonly onFormed?: MatchmakingImplSqlOptions['onFormed'];
};

function wrapped(client: SqlClient, wrap: ClientWrap | undefined): SqlClient {
  if (wrap === undefined) return client;
  const engine = getUnderlyingSqlClient(client);
  const inner = wrap(engine);
  if ('dbScope' in engine) Object.assign(inner, { dbScope: engine.dbScope });
  return new SqlClientImplAgnostic(inner);
}

export async function openLobby(
  backend: MatchmakingHarnessBackend,
  options: LobbyOptions
): Promise<Lobby> {
  const opened = await openHarnessStore(backend);
  const store = opened.openClient();
  let nextId = 0;
  assert.inRange(
    options.replicas,
    1,
    64,
    'lobby replica count must be between 1 and 64'
  );
  const replicas = Array.from(
    { length: options.replicas },
    () =>
      new MatchmakingImplSql({
        sqlClient: wrapped(opened.openClient(), options.wrap),
        schema: exampleAppSchema(),
        tuning: {
          now: () => 1_700_000_000_000,
          createId: () => `match-${String(++nextId)}`,
        },
        ...(options.restrictionsFor === undefined
          ? {}
          : { restrictionsFor: options.restrictionsFor }),
        ...(options.onFormed === undefined
          ? {}
          : { onFormed: options.onFormed }),
      })
  );
  try {
    for (const replica of replicas) await replica.ready();
    await createGamesTable(store);
  } catch (error) {
    await opened.close();
    throw error;
  }
  return { store, replicas, close: () => opened.close() };
}
