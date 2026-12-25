import {
  anyOf,
  anyPick,
  drawsFrom,
} from '@libs/game-scenarios-harness-ts/draws';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { Rng } from '@pkgs/harness-root-shared-ts/rng';
import type { TurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import { GAME_SIDES } from '@pkgs/turn-game-shared-ts/game-rules';
import type { Account } from './account';
import type { Opening } from './choices';
import { turnRulesOf, WINNING_LINES } from './choices';
import type { Facts } from './facts';
import { secretsOf } from './facts';

export type Table = {
  readonly games: TurnGames;
  readonly opening: Opening;
  readonly facts: Facts;
};

const NOTHING = 'nothing';

function movesOffered({ games, facts }: Table, game: Account) {
  const rules = turnRulesOf(games, game.position);
  if (rules.hands === undefined) return rules.legal(game.position);
  const { hidden } = secretsOf(facts, game.id);
  const side = GAME_SIDES[game.seats.indexOf(game.mover)];
  return hidden === null || side === undefined
    ? []
    : rules.hands.proposals(game.position, rules.hands.hand(hidden, side));
}

function plannedMove(
  { games, opening }: Table,
  { position, history, version }: Account
): string | null {
  const { line, played, from } = opening;
  const rules = turnRulesOf(games, position);
  const moves = from === null ? WINNING_LINES[rules.id]?.[line] : undefined;
  const next = moves?.[played + version];
  if (next === undefined) return null;
  return rules.play(position, next, history, []) === null ? null : next;
}

export function firstMove(table: Table, game: Account): string {
  return plannedMove(table, game) ?? movesOffered(table, game)[0] ?? NOTHING;
}

export function someMove(table: Table, game: Account | null, rng: Rng): string {
  const pick = anyPick(rng) % 10;
  if (game === null) return NOTHING;
  const planned = pick < 8 ? plannedMove(table, game) : null;
  if (planned !== null) return planned;
  const rules = turnRulesOf(table.games, game.position);
  const offered =
    pick === 9 ? rules.legal(rules.initial()) : movesOffered(table, game);
  return offered.length === 0 ? NOTHING : anyOf(offered, rng);
}

export function wholeSetup(
  games: TurnGames,
  position: string,
  pick: number
): string {
  const { setup } = turnRulesOf(games, position);
  return present(setup, 'rules for a setup').random(drawsFrom(pick), position);
}
