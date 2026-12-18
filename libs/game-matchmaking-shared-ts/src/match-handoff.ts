import { opponentRestrictions } from '@libs/friends-shared-ts/opponent-restrictions';
import {
  OPPONENT_SEARCH_RADIUS,
  OPPONENT_TIME_CONTROL_KEY,
  opponentPoolSignature,
} from '@libs/game-matchmaking-search-shared-ts/search-config';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import type {
  FormedParticipant,
  MatchFormation,
} from '@pkgs/matchmaking-sql-shared-ts/match-pass';
import { formMatches } from '@pkgs/matchmaking-sql-shared-ts/match-pass';
import { waitingPartitions } from '@pkgs/matchmaking-sql-shared-ts/waiting-partitions';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { sha256Hex } from '@pkgs/sync-engine-shared-ts/canonical';
import {
  gameSides,
  type TurnGames,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { createMultiplayerGame, readShownRatings } from './game-creation';
import {
  MultiplayerGameRepository,
  type MultiplayerOwnerFacts,
} from './game-repository';
import { offeredMatchChoices } from './match-choice';
import { multiplayerSeatOwners } from './multiplayer-roster';
import { projectFormedOpponentSearches } from './search-projection';

export type ColourTieBreak = () => boolean;

export function matchIdForSearch(searchId: string): string {
  return `match-${sha256Hex(searchId).slice(0, 32)}`;
}

export function rematchIdForGame(gameId: string): string {
  return `rematch:${gameId}`;
}

function matchIdFor(participants: readonly FormedParticipant[]): string {
  const first = participants.reduce((earliest, next) =>
    next.joinedAtMs < earliest.joinedAtMs ? next : earliest
  );
  return matchIdForSearch(first.id);
}

export function coinFromId(id: string): boolean {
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
      }>`SELECT id FROM chess_multiplayer_games WHERE match_id = ${fact.matchId}`
    ),
    games.matchmakingFacts(ownerIds),
    readShownRatings(tx, ownerIds, timeControl),
  ]);
  return { ownerIds, prior, players, preloadedRatings };
}

export async function acceptGameMatch(
  tx: SqlTx,
  fact: MatchFormation,
  ports: {
    readonly nowMs: number;
    readonly serverNow?: () => Date;
    readonly tieBreak: ColourTieBreak;
    readonly createId?: () => string;
  },
  rules: TurnGames
): Promise<void> {
  const timeControl = timeControlOf(fact);
  const seats = gameSides(rules.forControl(timeControl));
  assert.ok(
    fact.participants.length === seats.length,
    'a game match fills every declared seat'
  );
  const { ownerIds, prior, players, preloadedRatings } =
    await readAcceptanceFacts(tx, fact, timeControl);
  if (prior.length > 0) return;
  for (const person of fact.participants)
    assert.ok(
      players.get(person.ownerId)?.unfinished === 0,
      'an unfinished game makes its person unavailable'
    );
  const owners = multiplayerSeatOwners(
    seats,
    seats.length === 2
      ? colours(fact.participants, players, ports.tieBreak)
      : ownerIds
  );
  const writes: Promise<unknown>[] = [
    createMultiplayerGame(
      tx,
      {
        id: fact.matchId,
        ...owners,
        timeControl,
        rematchOf: null,
        nowMs: ports.nowMs,
        ...(ports.serverNow === undefined
          ? {}
          : { serverNow: ports.serverNow }),
        preloadedRatings,
        ...(ports.createId === undefined ? {} : { createId: ports.createId }),
      },
      rules
    ),
    projectFormedOpponentSearches(tx, {
      participantIds: fact.participants.map((person) => person.id),
      matchId: fact.matchId,
      timeControl,
      nowMs: ports.nowMs,
    }),
  ];
  await Promise.allSettled(writes);
  await Promise.all(writes);
}

export async function formGameMatches(
  tx: SqlTx,
  ports: {
    readonly nowMs: number;
    readonly serverNow?: () => Date;
    readonly createId: () => string;
    readonly tieBreak?: ColourTieBreak;
  },
  rules: TurnGames
): Promise<readonly string[]> {
  const owners: string[] = [];
  const sizes = [
    ...new Set(
      rules.games
        .filter((game) => game.capabilities.matchmaking !== undefined)
        .map((game) => gameSides(game.rules).length)
    ),
  ];
  const waiting = await waitingPartitions(tx, sizes);
  for (const control of offeredMatchChoices(rules)) {
    const signature = opponentPoolSignature(control.id, rules);
    if (!waiting.has(signature)) continue;
    await formMatches(tx, {
      nowMs: ports.nowMs,
      createId: ports.createId,
      matchIdFor,
      partitionSignature: signature,
      groupSize: gameSides(rules.forControl(control.id)).length,
      maxPairsPerPass: 500,
      radius: OPPONENT_SEARCH_RADIUS,
      restrictionsFor: opponentRestrictions,
      onFormed: async (transaction, fact) => {
        await acceptGameMatch(
          transaction,
          fact,
          {
            nowMs: ports.nowMs,
            ...(ports.serverNow === undefined
              ? {}
              : { serverNow: ports.serverNow }),
            tieBreak: ports.tieBreak ?? (() => coinFromId(ports.createId())),
            createId: ports.createId,
          },
          rules
        );
        owners.push(...fact.participants.map((person) => person.ownerId));
      },
    });
  }
  return owners;
}
