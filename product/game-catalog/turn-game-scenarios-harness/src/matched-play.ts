import { present } from '@platform/assert-shared/present';
import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import type {
  GameSide,
  TurnGames,
} from '@platform/turn-game-shared/game-rules';
import { gameSides } from '@platform/turn-game-shared/game-rules';
import { winningSides } from '@platform/turn-game-shared/game-winner';
import {
  type MultiplayerMove,
  playMultiplayerMove,
} from '@product/game-matchmaking-shared/game';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { chosen, nextPick } from '@product/game-scenarios-harness/draws';
import { checkRecoveredRecord, copyPlayout, nextLegalAction } from './records';
import type { Playout, Verdict } from './referee';
import { advance, legalAction } from './referee';

export type MatchDoubt = {
  readonly about: 'accepts' | 'shows' | 'refuses' | 'revision';
  readonly claim: string;
  readonly evidence: string;
};

export type Match<M> = {
  readonly playout: Playout<M>;
  readonly games: TurnGames;
  readonly doubts: MatchDoubt[];
  readonly orders: Order[];
  readonly play: typeof playMultiplayerMove;
  game: MultiplayerGame;
  hidden: string | null;
  tried: number;
  retries: number;
  note: string;
};

const PEOPLE = { white: 'ann', black: 'bob', red: 'cat', blue: 'dan' } as const;
const STRANGER = 'eve';

export function newMatch<M>(
  playout: Playout<M>,
  games: TurnGames,
  play = playMultiplayerMove
): Match<M> {
  const sides = gameSides(playout.rules);
  const seated = (side: GameSide): string | null =>
    sides.includes(side) ? PEOPLE[side] : null;
  return {
    playout,
    games,
    play,
    hidden: typeof playout.secret === 'string' ? playout.secret : null,
    orders: [],
    doubts: [],
    tried: 0,
    retries: 0,
    note: 'open',
    game: {
      id: 'match',
      white_id: PEOPLE.white,
      black_id: PEOPLE.black,
      red_id: seated('red'),
      blue_id: seated('blue'),
      fen: playout.position,
      pgn: '',
      revision: 0,
      turn: PEOPLE.white,
      outcome: 'ongoing',
      reason: null,
      time_control: null,
      white_ms: null,
      black_ms: null,
      red_ms: null,
      blue_ms: null,
      clock_at_ms: null,
      paused_at_ms: null,
      draw_offer_by: null,
      rematch_offer_by: null,
      rematch_of: null,
      white_rating: null,
      black_rating: null,
      white_rating_diff: null,
      black_rating_diff: null,
      setup_ready: playout.rules.setup === undefined ? null : sides.join(','),
    },
  };
}

type Order = {
  readonly person: string;
  readonly proposal: string;
  readonly revision: number;
};
type Reply =
  | ({ readonly kind: 'played' } & MultiplayerMove)
  | { readonly kind: 'refused' | 'crashed'; readonly text: string };

function send<M>(
  { game, games, play, hidden, playout: { secret } }: Match<M>,
  { person, proposal, revision }: Order
): Reply {
  try {
    const moved = play(
      game,
      {
        actorId: person,
        revision,
        uci: proposal,
        nowMs: 0,
        setups: typeof secret === 'string' ? null : secret,
        hidden,
      },
      games
    );
    return { kind: 'played', ...moved };
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    return error instanceof MutationError
      ? { kind: 'refused', text }
      : { kind: 'crashed', text };
  }
}

function winnersIn(
  { outcome, winners }: MultiplayerGame,
  sides: readonly GameSide[]
): readonly string[] {
  if (outcome !== 'draw') return sides.filter((side) => side === outcome);
  return winners ? winners.split(',') : sides;
}

function winnersOf(
  { winner }: Verdict,
  sides: readonly GameSide[]
): readonly string[] {
  if (winner === null) return [];
  return winner === 'draw'
    ? winningSides('draw', sides)
    : sides.filter((side) => winner.includes(side));
}

function compare<M>(match: Match<M>): void {
  const { game, playout } = match;
  const { referee, rules, model, over } = playout;
  const sides = gameSides(rules);
  const expected = JSON.stringify({
    position: playout.position,
    turn: over ? '' : PEOPLE[referee.turn(model)],
    winners: winnersOf(referee.verdict(model), sides),
    over,
  });
  const got = JSON.stringify({
    position:
      rules.setup !== undefined && over ? game.fen.split('~')[0] : game.fen,
    turn: game.turn,
    winners: winnersIn(game, sides),
    over: game.outcome !== 'ongoing',
  });
  if (got !== expected)
    match.doubts.push({
      about: 'shows',
      claim:
        'a matched game shows another position, turn or result than the rules give',
      evidence: `after ${playout.actions.join(' ')}: expected ${expected}, got ${got}`,
    });
}

export function going<M>({ playout, doubts }: Match<M>): boolean {
  return !playout.over && playout.doubts.length === 0 && doubts.length === 0;
}

export function playMatched<M>(match: Match<M>, action: string): void {
  const { playout, game } = match;
  const order = {
    person: PEOPLE[playout.referee.turn(playout.model)],
    proposal: action,
    revision: game.revision,
  };
  const reply = send(match, order);
  const before = playout.position;
  advance(playout, action);
  if (reply.kind === 'played') {
    match.orders.push(order);
    match.game = reply.game;
    match.hidden = reply.hidden;
    if (reply.game.revision !== match.orders.length)
      match.doubts.push({
        about: 'revision',
        claim: 'the revision disagrees with the number of accepted moves',
        evidence: `revision ${String(reply.game.revision)} after ${String(match.orders.length)} moves`,
      });
    return compare(match);
  }
  match.doubts.push({
    about: 'accepts',
    claim:
      'a legal move by the person to move is not accepted in a matched game',
    evidence: `${action} at ${before} was ${reply.kind}: ${reply.text}`,
  });
}

function wrongOrder<M>(match: Match<M>, pick: number): Order | null {
  const { playout, game } = match;
  const { referee, model, over } = playout;
  const person = PEOPLE[referee.turn(model)];
  const legal = over ? 'pass' : (legalAction(playout, pick) ?? 'pass');
  const kind = over ? 0 : pick % 3;
  if (kind === 0)
    return {
      proposal: legal,
      revision: game.revision,
      person: over
        ? person
        : chosen(
            [...Object.values(PEOPLE), STRANGER].filter(
              (someone) => someone !== person
            ),
            nextPick(pick)
          ),
    };
  if (kind === 1)
    return {
      person,
      proposal: legal,
      revision: game.revision + (nextPick(pick) % 2 === 0 ? 1 : -1),
    };
  const proposal = referee.candidate(model, nextPick(pick));
  return referee.allows(model, proposal)
    ? null
    : { person, proposal, revision: game.revision };
}

export function tryMatched<M>(match: Match<M>, pick: number): void {
  const order = wrongOrder(match, pick);
  if (match.playout.over) match.tried += 1;
  match.note = 'nothing wrong to try';
  if (order === null) return;
  expectRefusal(match, order);
}

export function retryMatched<M>(match: Match<M>, pick: number): void {
  if (match.playout.over) match.tried += 1;
  expectRefusal(match, chosen(match.orders, pick));
  match.retries++;
}

function expectRefusal<M>(match: Match<M>, order: Order): void {
  const before = JSON.stringify(match.game);
  const reply = send(match, order);
  match.note = reply.kind;
  if (JSON.stringify(match.game) !== before)
    match.doubts.push({
      about: 'revision',
      claim: 'a refused move changed the stored game',
      evidence: `${JSON.stringify(order)} changed ${before} to ${JSON.stringify(match.game)}`,
    });
  if (reply.kind !== 'refused')
    match.doubts.push({
      about: 'refuses',
      claim: 'a matched game does not refuse a move it must refuse',
      evidence: `${JSON.stringify(order)} at ${match.game.fen}: ${reply.kind}`,
    });
}

function checkMatch<M>({
  game,
  games,
  hidden,
  playout,
  doubts,
}: Match<M>): void {
  const doubt = doubts[0] ?? playout.doubts[0];
  if (doubt !== undefined)
    throw new BrokenContract(doubt.claim, doubt.evidence);
  if (typeof playout.secret === 'string' && hidden !== playout.secret)
    throw new BrokenContract(
      'the stored deal differs from the deal after the accepted moves',
      `at revision ${String(game.revision)}`
    );
  const rules = present(
    games.turnsForPosition(game.fen),
    'a matched turn game'
  );
  if (playout.trail[0] === (rules.matchedInitial?.() ?? rules.initial()))
    checkRecoveredRecord(
      playout,
      rules.moves(game.fen, game.pgn, []),
      game.fen
    );
}

export function recoverMatch<M>(surface: Match<M>): void {
  checkMatch(surface);
  if (surface.playout.over) return;
  const copy: Match<M> = {
    ...surface,
    game: { ...surface.game },
    orders: [...surface.orders],
    doubts: [],
    playout: copyPlayout(surface.playout),
  };
  playMatched(copy, nextLegalAction(copy.playout));
  checkMatch(copy);
}
