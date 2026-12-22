import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { MULTIPLAYER_TABLES } from '@libs/game-matchmaking-shared-ts/multiplayer-tables';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  matchmakingMatched,
  matchmakingOwners,
  matchmakingRequests,
  matchmakingWaiting,
} from '@pkgs/matchmaking-sql-shared-ts/tables';
import { reconcileOutbox } from '@pkgs/outbox-shared-ts/reconcile';
import {
  createTurnGames,
  type GameRules,
  type GameSide,
} from '@pkgs/turn-game-shared-ts/game-rules';

const SIDES = ['white', 'black', 'red', 'blue'] as const;
const PLAYS = 8;

type Table = {
  readonly ply: number;
  readonly scores: readonly number[];
};
type Hands = readonly (readonly string[])[];

const PREFIX = 'card-table:';
const tableOf = (position: string): Table =>
  JSON.parse(position.slice(PREFIX.length));
const positionOf = (table: Table): string => PREFIX + JSON.stringify(table);
const handsOf = (hidden: string): Hands => JSON.parse(hidden);

function lowest(table: Table, sides: readonly GameSide[]): readonly GameSide[] {
  const score = (side: GameSide) =>
    present(table.scores[SIDES.indexOf(side)], 'a score');
  const best = Math.min(...sides.map(score));
  return sides.filter((side) => score(side) === best);
}

export const CARD_TABLE: GameRules = {
  id: 'card-table',
  sides: SIDES,
  recognizes: (position) => position.startsWith(PREFIX),
  initial: () => positionOf({ ply: 0, scores: [0, 0, 0, 0] }),
  replay: () => positionOf({ ply: 0, scores: [0, 0, 0, 0] }),
  legal: () => [],
  canWin: () => true,
  moves: () => [],
  hands: {
    deal: () =>
      JSON.stringify([
        ['1', '2'],
        ['3', '4'],
        ['5', '6'],
        ['7', '8'],
      ]),
    hand: (hidden, side) =>
      present(handsOf(hidden)[SIDES.indexOf(side)], 'a hand').join(','),
    resolve: (position, card, hidden) => {
      const seat = tableOf(position).ply % SIDES.length;
      const hands = handsOf(hidden);
      return present(hands[seat], 'the hand to play from').includes(card)
        ? {
            action: card,
            hidden: JSON.stringify(
              hands.map((hand, at) =>
                at === seat ? hand.filter((held) => held !== card) : hand
              )
            ),
          }
        : { refusal: 'not your card' };
    },
    proposals: (_position, hand) => hand.split(','),
  },
  play: (position, card, history) => {
    const { ply, scores } = tableOf(position);
    const seat = ply % SIDES.length;
    const next: Table = {
      ply: ply + 1,
      scores: scores.map((score, at) =>
        at === seat ? score + Number(card) : score
      ),
    };
    const over = next.ply === PLAYS;
    return {
      position: positionOf(next),
      history: history === '' ? card : `${history} ${card}`,
      turn: present(SIDES[next.ply % SIDES.length], 'the next side'),
      label: card,
      winner: over ? lowest(next, SIDES) : null,
      reason: over ? 'lowest total' : null,
    };
  },
};

export const TURN_SECONDS = 30;

export const CARD_TABLES = createTurnGames([
  {
    rules: CARD_TABLE,
    capabilities: {
      'vs-bot': {
        bots: {
          difficulties: ['medium'],
          choose: (_position, _difficulty, _random, hand) =>
            hand?.split(',')[0] ?? null,
        },
      },
      matchmaking: {
        namespace: 'card-table/',
        notice: { side: String, ending: String },
        turnLimit: {
          seconds: TURN_SECONDS,
          winners: (position, stayed) => lowest(tableOf(position), stayed),
        },
      },
      history: { record: () => '' },
    },
  },
]);

export function tableAt(ply: number, scores = [0, 0, 0, 0]): string {
  return positionOf({ ply, scores });
}

const PEOPLE = ['alice', 'bob', 'carol', 'dave'] as const;

export function cardGame(
  patch: Partial<MultiplayerGame> = {}
): MultiplayerGame {
  const revision = patch.revision ?? 0;
  return {
    id: 'cards-1',
    white_id: 'alice',
    black_id: 'bob',
    red_id: 'carol',
    blue_id: 'dave',
    fen: tableAt(revision),
    pgn: '',
    revision,
    turn: present(PEOPLE[revision % 4], 'whose turn it is'),
    outcome: 'ongoing',
    reason: null,
    time_control: 'card-table/play',
    white_ms: null,
    black_ms: null,
    red_ms: null,
    blue_ms: null,
    clock_at_ms: null,
    paused_at_ms: null,
    draw_offer_by: '',
    rematch_offer_by: '',
    rematch_of: null,
    white_rating: '1500?',
    black_rating: '1500?',
    red_rating: '1500?',
    blue_rating: '1500?',
    white_rating_diff: null,
    black_rating_diff: null,
    setup_ready: null,
    ...patch,
  };
}

export async function openCardTable() {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    matchmakingOwners,
    matchmakingRequests,
    matchmakingWaiting,
    matchmakingMatched,
  ]);
  await reconcileOutbox(db);
  return db;
}
