import { expect, test } from 'bun:test';
import {
  createTurnGames,
  gameSides,
} from '@platform/turn-game-shared/game-rules';
import { playMultiplayerMove } from '@product/game-matchmaking-shared/game';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  decodeTurnTimes,
  encodeTurnTime,
} from '@product/game-matchmaking-shared/multiplayer-clock';
import { multiplayerSideOf } from '@product/game-matchmaking-shared/multiplayer-roster';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import {
  isTurnHarnessGame,
  type TurnHarnessGame,
} from '@product/game-session-harness/harness-game';
import { present } from './present-value';

const games = createTurnGames(HARNESS_GAMES.map((g) => g.shared.registration));
const startMs = 180_000;

function match(variant: TurnHarnessGame, fen: string): MultiplayerGame {
  const { namespace } = present(
    variant.shared.registration.capabilities.matchmaking,
    'matchmaking'
  );
  const sides = gameSides(variant.shared.turnGame.rules);
  return {
    id: 'match',
    white_id: 'alice',
    black_id: 'bob',
    red_id: sides.includes('red') ? 'carol' : null,
    blue_id: sides.includes('blue') ? 'dan' : null,
    fen,
    pgn: '',
    revision: 0,
    turn: 'alice',
    outcome: 'ongoing',
    reason: null,
    time_control: namespace + '3+2',
    white_ms: startMs,
    black_ms: startMs,
    red_ms: sides.includes('red') ? startMs : null,
    blue_ms: sides.includes('blue') ? startMs : null,
    clock_at_ms: 0,
    paused_at_ms: null,
    draw_offer_by: null,
    rematch_offer_by: null,
    rematch_of: null,
    white_rating: null,
    black_rating: null,
    white_rating_diff: null,
    black_rating_diff: null,
    setup_ready: variant.fixtures.setups ? sides.join(',') : null,
  };
}

function playMatch(
  variant: TurnHarnessGame,
  fen: string,
  proposals: readonly string[]
) {
  const { rules } = variant.shared.turnGame;
  const sides = gameSides(rules);
  const balances = {
    white: startMs,
    black: startMs,
    red: startMs,
    blue: startMs,
  };
  let game = match(variant, fen);
  let hidden = variant.fixtures.knownDeal?.hidden ?? null;
  let nowMs = 0;
  let text = '';
  const expected = [];
  for (const [ply, uci] of proposals.entries()) {
    const side = present(multiplayerSideOf(game, game.turn), 'mover');
    const spentMs = ply % 2 === 0 ? 107 + ply : 3021 + ply;
    nowMs += spentMs;
    const next = playMultiplayerMove(
      game,
      {
        actorId: game.turn,
        revision: ply,
        nowMs,
        uci,
        setups: variant.fixtures.setups ?? null,
        hidden,
      },
      games
    );
    text += encodeTurnTime(game, next.game) ?? '';
    game = next.game;
    hidden = next.hidden;
    if (ply < sides.length) expected.push(null);
    else {
      balances[side] += 2000 - spentMs;
      expected.push({ side, spentMs, remainingMs: balances[side] });
    }
    for (const seat of sides) expect(game[`${seat}_ms`]).toBe(balances[seat]);
  }
  expect(game.outcome).toBe('white');
  const moves = rules.moves(game.fen, game.pgn, []);
  expect(moves).toHaveLength(proposals.length);
  const times = decodeTurnTimes(text, moves.length);
  expect(times).toEqual(expected);
  return times;
}

for (const variant of HARNESS_GAMES) {
  if (
    !isTurnHarnessGame(variant) ||
    !variant.shared.registration.capabilities.matchmaking?.clockChoices
  )
    continue;
  const { rules } = variant.shared.turnGame;
  const victory = variant.fixtures.firstSideVictory;
  test(
    variant.shared.id +
      ' skips the free opening moves and records each paid turn through victory',
    () => {
      playMatch(variant, rules.initial(), victory);
    }
  );
  if (variant.shared.id === 'battleship')
    test('a matched hit streak keeps charging the shooter until a miss passes the turn', () => {
      const fen = present(
        rules.configuration?.apply(rules.initial(), 'streak'),
        'streak'
      );
      const hits = victory.filter((_, i) => i % 2 === 0);
      const times = playMatch(variant, fen, [
        ...hits.slice(0, 4),
        'a1',
        'a2',
        ...hits.slice(4),
      ]);
      expect(times?.slice(0, 7).map((time) => time?.side)).toEqual([
        undefined,
        undefined,
        'white',
        'white',
        'white',
        'black',
        'white',
      ]);
    });
}
