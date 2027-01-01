import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import { ratingWithin } from '@platform/matchmaking-harness/attrs';
import type { MatchmakingParts } from '@platform/matchmaking-harness/matchmaking-world';
import { delegating } from '@platform/matchmaking-harness/matchmaking-world';
import {
  MATCHMAKING_TARGET,
  matchmakingDefinition,
} from '@platform/matchmaking-harness/system';
import { MatchmakingDevice } from '@platform/matchmaking-shared/device';
import type { CurrentSearch } from '@platform/matchmaking-shared/identity';
import type { Matchmaking } from '@platform/matchmaking-shared/matchmaking';
import type {
  DistanceFormula,
  StatusResult,
} from '@platform/matchmaking-shared/types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';

type Fault = (server: Matchmaking, index: number) => Partial<Matchmaking>;

const everyServer = (fault: Fault): MatchmakingParts => ({
  serverOf: (server, index) => ({
    ...delegating(server),
    ...fault(server, index),
  }),
});

function ownerIn(participantId: string): string {
  return /^\["([^"]+)"/.exec(participantId)?.[1] ?? 'nobody';
}

const widensEveryRange = everyServer((server) => ({
  join: (input) => server.join({ ...input, formulas: [ratingWithin(9_999)] }),
}));

const forgetsPools = everyServer((server) => ({
  join: (input) =>
    server.join({
      ...input,
      formulas: input.formulas.map(({ partition: _, ...formula }) => formula),
    }),
}));

const forgetsGroupSizes = everyServer((server) => ({
  join: (input) => server.join({ ...input, groupSize: 2 }),
}));

const forgetsRestrictions = everyServer(() => ({
  setRestriction: () => Promise.resolve(),
}));

const onlySaysItStopped = everyServer((server) => ({
  leave: async (input) => {
    const shown = await server.status(input.ownerId, input.participantId);
    return { removed: shown?.status === 'waiting' };
  },
}));

const ignoresUnavailability = everyServer(() => ({
  setAvailable: () => Promise.resolve(),
}));

const letsAnybodyStop = everyServer((server) => ({
  leave: (input) =>
    server.leave({ ...input, ownerId: ownerIn(input.participantId) }),
}));

const refusesToStop = everyServer(() => ({
  leave: () => Promise.resolve({ removed: false }),
}));

class ForgetfulDevice extends MatchmakingDevice {
  override view(): CurrentSearch | null {
    return this.connected() ? super.view() : null;
  }
}

const showsAnybody = everyServer((server) => ({
  status: (_person, participantId) =>
    server.status(ownerIn(participantId), participantId),
}));

const startsAgainOnARepeat = everyServer((server) => {
  const times = new Map<string, number>();
  return {
    join: (input) => {
      const seen = times.get(input.requestId) ?? 0;
      times.set(input.requestId, seen + 1);
      const requestId =
        seen === 0 ? input.requestId : `${input.requestId}-${String(seen)}`;
      return server.join({ ...input, requestId });
    },
  };
});

const countsTheEarlierChangeLast = everyServer((server) => {
  const earlier = new Map<string, readonly DistanceFormula[]>();
  return {
    updateFormulas: async (input, formulas) => {
      const answer = await server.updateFormulas(input, formulas);
      const before = earlier.get(input.participantId);
      earlier.set(input.participantId, formulas);
      if (before !== undefined)
        await server.updateFormulas(
          { ...input, requestId: `${input.requestId}-late` },
          before
        );
      return answer;
    },
  };
});

const answersFromMemory: MatchmakingParts = {
  serverOf: (server, index) => {
    const known = new Map<string, StatusResult | null>();
    if (index === 0) return server;
    return {
      ...delegating(server),
      status: async (person, id) => {
        const answer = known.get(id) ?? (await server.status(person, id));
        known.set(id, answer);
        return answer;
      },
      join: async (input) => {
        const answer = await server.join(input);
        if (answer.participantId !== null)
          known.set(
            answer.participantId,
            await server.status(input.ownerId, answer.participantId)
          );
        return answer;
      },
    };
  },
};

const renamesMatches = everyServer((server) => {
  const times = new Map<string, number>();
  return {
    status: async (person, id) => {
      const answer = await server.status(person, id);
      if (answer?.status !== 'matched') return answer;
      const seen = (times.get(id) ?? 0) + 1;
      times.set(id, seen);
      return seen < 3 ? answer : { ...answer, matchId: `${answer.matchId}-b` };
    },
  };
});

const refusesToPairTheEast = everyServer((server) => ({
  join: (input) =>
    server.join({
      ...input,
      formulas: input.formulas.map((formula) =>
        formula.partition === undefined ? formula : { ...formula, numeric: [] }
      ),
      ...(input.formulas[0]?.partition === undefined ? {} : { groupSize: 16 }),
    }),
}));

const showsWhatWasWaiting = everyServer((server) => ({
  current: async (person) => {
    const shown = await server.current(person);
    return shown?.result?.status === 'matched'
      ? { ...shown, result: { ...shown.result, status: 'waiting' as const } }
      : shown;
  },
}));

function withoutTransactions(client: SqlClient): SqlClient {
  return {
    connect: () => client.connect(),
    disconnect: () => client.disconnect(),
    prepare: (query) => client.prepare(query),
    query: (query) => client.query(query),
    run: (query) => client.run(query),
    transaction: (work) => work(client),
  };
}

function newestRowsFirst(client: SqlClient): SqlClient {
  return {
    ...withoutTransactions(client),
    query: async (query) => {
      const rows = await client.query(query);
      return /ORDER BY w\.accepted_order ASC/i.test(query.sql)
        ? [...rows].reverse()
        : rows;
    },
  };
}

function newestFirst(client: SqlClient): SqlClient {
  return {
    ...newestRowsFirst(client),
    transaction: (work, mode) =>
      client.transaction((tx) => work(newestRowsFirst(tx)), mode),
  };
}

function leavesMatchedWaitsOpen(client: SqlClient): SqlClient {
  return {
    ...withoutTransactions(client),
    transaction: async (work, mode) => {
      const result = await client.transaction(work, mode);
      await client.run(
        sql`UPDATE matchmaking_waiting SET deleted_at = NULL WHERE id IN (SELECT id FROM matchmaking_matched)`
      );
      return result;
    },
  };
}

function defect(
  name: string,
  breaks: string,
  parts: MatchmakingParts
): KnownDefect {
  return {
    name,
    breaks: `matchmaking.${breaks}`,
    faulty: systemTarget(
      matchmakingDefinition(
        `services/matchmaking@${name.replaceAll(' ', '-')}`,
        parts
      )
    ),
    correct: MATCHMAKING_TARGET,
  };
}

export const MATCHMAKING_DEFECTS: readonly KnownDefect[] = [
  defect(
    'widens every range',
    'matched-people-accept-each-other',
    widensEveryRange
  ),
  defect('forgets pools', 'pools-never-mix', forgetsPools),
  defect('forgets group sizes', 'match-is-complete', forgetsGroupSizes),
  defect(
    'forgets restrictions',
    'restricted-people-never-match',
    forgetsRestrictions
  ),
  defect('only says it stopped', 'ended-wait-stays-ended', onlySaysItStopped),
  defect(
    'ignores unavailability',
    'unavailable-people-never-wait',
    ignoresUnavailability
  ),
  defect('lets anybody stop a wait', 'only-the-owner-acts', letsAnybodyStop),
  defect('refuses to stop a wait', 'owner-keeps-control', refusesToStop),
  defect('forgets its view while offline', 'offline-device-keeps-its-view', {
    deviceOf: (person, ports) => new ForgetfulDevice(person, ports),
  }),
  defect('shows anybody a wait', 'waits-are-private', showsAnybody),
  defect(
    'starts again on a repeat',
    'repeated-request-keeps-its-answer',
    startsAgainOnARepeat
  ),
  defect(
    'counts the earlier change last',
    'matched-people-accept-each-other',
    countsTheEarlierChangeLast
  ),
  defect('answers from memory', 'replicas-agree', answersFromMemory),
  defect('renames matches', 'match-is-final', renamesMatches),
  defect(
    'refuses to pair the east',
    'compatible-people-get-matched',
    refusesToPairTheEast
  ),
  defect(
    'shows what was waiting',
    'returning-devices-show-the-outcome',
    showsWhatWasWaiting
  ),
  defect('writes without transactions', 'accepted-wait-is-kept', {
    databaseOf: withoutTransactions,
  }),
  defect('writes without transactions', 'one-wait-per-person', {
    databaseOf: withoutTransactions,
  }),
  defect('leaves matched waits open', 'storage-holds-only-open-waits', {
    databaseOf: leavesMatchedWaitsOpen,
  }),
  defect('pairs the newest first', 'earlier-waits-go-first', {
    databaseOf: newestFirst,
  }),
];
