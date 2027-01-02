import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { asKeyword } from '@platform/keyword-shared/keyword';
import type {
  FormedParticipant,
  MatchFormation,
} from '@platform/matchmaking-sql-shared/match-pass';
import { formMatches } from '@platform/matchmaking-sql-shared/match-pass';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import {
  gameSides,
  type TurnGames,
} from '@platform/turn-game-shared/game-rules';
import { readyOpponentPools } from '@product/game-matchmaking-search-shared/ready-opponent-pools';
import {
  OPPONENT_SEARCH_RADIUS,
  OPPONENT_TIME_CONTROL_KEY,
  opponentPoolSignature,
} from '@product/game-matchmaking-search-shared/search-config';
import { prefetchMultiplayerTopics } from '@product/match-projection-shared/multiplayer-topics';
import { matchIdForSearch } from './durable-names';
import { createMultiplayerGame, readShownRatings } from './game-creation';
import {
  MultiplayerGameRepository,
  type MultiplayerOwnerFacts,
} from './game-repository';
import {
  agreedStakes,
  askedStakes,
  OPPONENT_STAKES_KEY,
  offeredMatchChoices,
  PLAY_STAKES,
  type PlayStakes,
} from './match-choice';
import { multiplayerSeatOwners } from './multiplayer-roster';
import { projectFormedOpponentSearches } from './search-projection';

type ColourTieBreak = () => boolean;

function matchIdFor(participants: readonly FormedParticipant[]): string {
  const first = participants.reduce((earliest, next) =>
    next.joinedAtMs < earliest.joinedAtMs ? next : earliest
  );
  return matchIdForSearch(first.id);
}

function coinFromId(id: string): boolean {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return (hash & 1) === 0;
}

function timeControlOf(fact: MatchFormation): string {
  const control = present(fact.participants[0], 'fact.participants[0]').data[
    asKeyword(OPPONENT_TIME_CONTROL_KEY)
  ];
  assert.ok(typeof control === 'string', 'a game match has a time control');
  return control;
}

function formedStakes(fact: MatchFormation): PlayStakes {
  return agreedStakes(
    fact.participants.map((person) =>
      askedStakes(person.data[asKeyword(OPPONENT_STAKES_KEY)])
    )
  );
}

function colours(
  people: readonly FormedParticipant[],
  players: ReadonlyMap<string, MultiplayerOwnerFacts>,
  tieBreak: ColourTieBreak
): readonly [string, string] {
  const [first, second] = [
    present(people[0], 'people[0]').ownerId,
    present(people[1], 'people[1]').ownerId,
  ];
  const a = present(players.get(first), 'players.get(first)').colourBalance;
  const b = present(players.get(second), 'players.get(second)').colourBalance;
  const firstIsWhite = a === b ? tieBreak() : a < b;
  return firstIsWhite ? [first, second] : [second, first];
}

type AcceptanceFacts = Awaited<ReturnType<typeof readAcceptanceFacts>>;

type AcceptancePorts = {
  readonly nowMs: number;
  readonly serverNow?: () => Date;
  readonly tieBreak: ColourTieBreak;
  readonly createId?: () => string;
};

async function readAcceptanceFacts(
  tx: SqlTx,
  fact: MatchFormation,
  timeControl: string
) {
  const ownerIds = fact.participants.map((person) => person.ownerId);
  const games = new MultiplayerGameRepository(tx);
  const [prior, players, preloadedRatings] = await Promise.all([
    tx.query(
      sql<{
        id: string;
      }>`SELECT id FROM chess_multiplayer_games WHERE match_id = ${fact.matchId}
        OR (match_id IS NULL AND id = ${fact.matchId})`
    ),
    games.matchmakingFacts(ownerIds),
    readShownRatings(tx, ownerIds, timeControl),
  ]);
  return { ownerIds, prior, players, preloadedRatings };
}

function partitionOpponentBlocksSql(
  partitionSignature: string,
  groupSize: number
) {
  return sql<{ readonly owner_a: string; readonly owner_b: string }>`
      SELECT b.blocker_id AS owner_a, b.blocked_id AS owner_b
        FROM friends_blocks AS b
        JOIN matchmaking_waiting AS blocker ON blocker.owner_id = b.blocker_id
        JOIN matchmaking_waiting AS blocked ON blocked.owner_id = b.blocked_id
        JOIN matchmaking_owners AS blocker_owner ON blocker_owner.id = blocker.owner_id
        JOIN matchmaking_owners AS blocked_owner ON blocked_owner.id = blocked.owner_id
       WHERE b.deleted_at IS NULL
         AND blocker.deleted_at IS NULL
         AND blocked.deleted_at IS NULL
         AND blocker.partition_signature = ${partitionSignature}
         AND blocker.group_size = ${groupSize}
         AND blocked.partition_signature = ${partitionSignature}
         AND blocked.group_size = ${groupSize}
         AND blocker_owner.available = ${true}
         AND blocker_owner.current_id = blocker.id
         AND blocked_owner.available = ${true}
         AND blocked_owner.current_id = blocked.id`;
}

function partitionOpponentBlocks(
  tx: SqlTx,
  partitionSignature: string,
  groupSize: number
): Promise<readonly (readonly [string, string])[]> {
  return tx
    .query(partitionOpponentBlocksSql(partitionSignature, groupSize))
    .then((rows) => rows.map((row) => [row.owner_a, row.owner_b] as const));
}

async function writeAcceptedMatch(args: {
  readonly tx: SqlTx;
  readonly fact: MatchFormation;
  readonly facts: AcceptanceFacts;
  readonly ports: AcceptancePorts;
  readonly rules: TurnGames;
}): Promise<void> {
  const { tx, fact, facts, ports, rules } = args;
  if (facts.prior.length > 0) return;
  const timeControl = timeControlOf(fact);
  const seats = gameSides(rules.forControl(timeControl));
  for (const person of fact.participants)
    assert.ok(
      facts.players.get(person.ownerId)?.unfinished === 0,
      'an unfinished game makes its person unavailable'
    );
  const owners = multiplayerSeatOwners(
    seats,
    seats.length === 2
      ? colours(fact.participants, facts.players, ports.tieBreak)
      : facts.ownerIds
  );
  const writes: Promise<unknown>[] = [
    createMultiplayerGame(
      tx,
      {
        id: fact.matchId,
        ...owners,
        timeControl,
        stakes: formedStakes(fact),
        rematchOf: null,
        nowMs: ports.nowMs,
        ...(ports.serverNow === undefined
          ? {}
          : { serverNow: ports.serverNow }),
        preloadedRatings: facts.preloadedRatings,
        ...(ports.createId === undefined ? {} : { createId: ports.createId }),
      },
      rules
    ),
    projectFormedOpponentSearches(tx, {
      participantIds: fact.participants.map((person) => person.id),
      participants: fact.participants,
      matchId: fact.matchId,
      timeControl,
      nowMs: ports.nowMs,
    }),
    prefetchMultiplayerTopics(tx, facts.ownerIds),
  ];
  await Promise.allSettled(writes);
  await Promise.all(writes);
}

export async function acceptGameMatch(
  tx: SqlTx,
  fact: MatchFormation,
  ports: AcceptancePorts,
  rules: TurnGames
): Promise<void> {
  const timeControl = timeControlOf(fact);
  const seats = gameSides(rules.forControl(timeControl));
  assert.ok(
    fact.participants.length === seats.length,
    'a game match fills every declared seat'
  );
  await writeAcceptedMatch({
    tx,
    fact,
    facts: await readAcceptanceFacts(tx, fact, timeControl),
    ports,
    rules,
  });
}

type FormationPorts = {
  readonly onExpired?: (owners: readonly string[]) => void;
  readonly nowMs: number;
  readonly serverNow?: () => Date;
  readonly createId: () => string;
  readonly tieBreak?: ColourTieBreak;
  readonly duringWrites?: (tx: SqlTx) => Promise<unknown>;
};

function acceptancePorts(ports: FormationPorts): AcceptancePorts {
  return {
    nowMs: ports.nowMs,
    ...(ports.serverNow === undefined ? {} : { serverNow: ports.serverNow }),
    tieBreak: ports.tieBreak ?? (() => coinFromId(ports.createId())),
    createId: ports.createId,
  };
}

function matchmakingSizes(rules: TurnGames): number[] {
  return [
    ...new Set(
      rules.games
        .filter((game) => game.capabilities.matchmaking !== undefined)
        .map((game) => gameSides(game.rules).length)
    ),
  ];
}

async function rememberAcceptance(
  tx: SqlTx,
  fact: MatchFormation,
  rules: TurnGames,
  prepared: Map<string, AcceptanceFacts>
): Promise<void> {
  const timeControl = timeControlOf(fact);
  const seats = gameSides(rules.forControl(timeControl));
  assert.ok(
    fact.participants.length === seats.length,
    'a game match fills every declared seat'
  );
  prepared.set(fact.matchId, await readAcceptanceFacts(tx, fact, timeControl));
}

async function finishFormedMatch(
  tx: SqlTx,
  fact: MatchFormation,
  run: {
    readonly prepared: Map<string, AcceptanceFacts>;
    readonly acceptance: AcceptancePorts;
    readonly rules: TurnGames;
    readonly duringWrites?: (tx: SqlTx) => Promise<unknown>;
    readonly owners: string[];
  }
): Promise<void> {
  const facts = present(run.prepared.get(fact.matchId), 'prepared acceptance');
  const writes = [
    writeAcceptedMatch({
      tx,
      fact,
      facts,
      ports: run.acceptance,
      rules: run.rules,
    }),
    run.duringWrites?.(tx) ?? Promise.resolve(),
  ];
  await Promise.allSettled(writes);
  await Promise.all(writes);
  run.owners.push(...fact.participants.map((person) => person.ownerId));
}

async function formOfferedPool(
  run: {
    readonly tx: SqlTx;
    readonly ports: FormationPorts;
    readonly rules: TurnGames;
    readonly prepared: Map<string, AcceptanceFacts>;
    readonly owners: string[];
  },
  controlId: string,
  signature: string
): Promise<void> {
  const groupSize = gameSides(run.rules.forControl(controlId)).length;
  const acceptance = acceptancePorts(run.ports);
  await formMatches(run.tx, {
    nowMs: run.ports.nowMs,
    createId: run.ports.createId,
    matchIdFor,
    partitionSignature: signature,
    groupSize,
    maxPairsPerPass: 500,
    radius: OPPONENT_SEARCH_RADIUS,
    restrictionScan: (transaction) =>
      partitionOpponentBlocks(transaction, signature, groupSize),
    restrictionScanQuery: partitionOpponentBlocksSql(signature, groupSize),
    prepare: (transaction, fact) =>
      rememberAcceptance(transaction, fact, run.rules, run.prepared),
    onFormed: (transaction, fact) =>
      finishFormedMatch(transaction, fact, {
        prepared: run.prepared,
        acceptance,
        rules: run.rules,
        ...(run.ports.duringWrites === undefined
          ? {}
          : { duringWrites: run.ports.duringWrites }),
        owners: run.owners,
      }),
  });
}

const searchPools = [false, true].flatMap((monitor) =>
  PLAY_STAKES.map((stakes) => ({ monitor, stakes }))
);

export async function formGameMatches(
  tx: SqlTx,
  ports: FormationPorts,
  rules: TurnGames
): Promise<readonly string[]> {
  const owners: string[] = [];
  const prepared = new Map<string, AcceptanceFacts>();
  const expired: string[] = [];
  const waiting = await readyOpponentPools(
    tx,
    matchmakingSizes(rules),
    ports.nowMs,
    expired
  );
  if (expired.length) ports.onExpired?.(expired);
  if (waiting.size === 0) return owners;
  for (const control of offeredMatchChoices(rules)) {
    for (const { monitor, stakes } of searchPools) {
      const signature = opponentPoolSignature(
        control.id,
        rules,
        monitor,
        stakes
      );
      if (!waiting.has(signature)) continue;
      await formOfferedPool(
        { tx, ports, rules, prepared, owners },
        control.id,
        signature
      );
    }
  }
  return owners;
}
