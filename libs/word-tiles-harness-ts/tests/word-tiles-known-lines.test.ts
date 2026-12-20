import { describe, expect, test } from 'bun:test';
import type { TurnHarnessGame } from '@libs/game-session-harness-ts/harness-game';
import {
  WORD_TILES_3_HARNESS_GAME,
  WORD_TILES_4_HARNESS_GAME,
  WORD_TILES_HARNESS_GAME,
} from '@libs/word-tiles-harness-ts/word-tiles-harness-game';
import { decodePosition } from '@libs/word-tiles-shared-ts/word-tiles-position';
import { wordTilesHands } from '@libs/word-tiles-shared-ts/word-tiles-rules';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { gameSides } from '@pkgs/turn-game-shared-ts/game-rules';

const FINAL_SCORES = new Map([
  [WORD_TILES_HARNESS_GAME, [27, -6]],
  [WORD_TILES_3_HARNESS_GAME, [26, -6, -11]],
  [WORD_TILES_4_HARNESS_GAME, [26, 9, 18, -13]],
]);

function playVictory(game: TurnHarnessGame) {
  const rules = game.shared.turnGame.rules;
  const sides = gameSides(rules);
  let position = rules.initial();
  let hidden = present(game.fixtures.knownDeal, 'known deal').hidden;
  let history = '';
  for (const [ply, proposal] of game.fixtures.firstSideVictory.entries()) {
    const seat = ply % sides.length;
    expect(decodePosition(position)?.turn).toBe(seat);
    const resolution = wordTilesHands.resolve(position, proposal, hidden);
    if ('refusal' in resolution) throw new Error(resolution.refusal);
    const played = rules.play(position, resolution.action, history, []);
    if (played === null) throw new Error(`${resolution.action} refused`);
    ({ position, history } = played);
    hidden = resolution.hidden;
    expect(played.winner).toBe(
      ply === game.fixtures.firstSideVictory.length - 1 ? 'white' : null
    );
  }
  return { position, history, hidden };
}

function checkRackExchanges(game: TurnHarnessGame) {
  const rules = game.shared.turnGame.rules;
  const sides = gameSides(rules);
  const match = present(game.shared.capabilities.matchmaking, 'matchmaking');
  const { hidden } = present(game.fixtures.knownDeal, 'known deal');
  let position = rules.initial();
  for (const active of sides) {
    const name = match.notice.side(active);
    expect(match.notice.timeoutDraw?.(active)).toContain(name);
    for (const owner of sides) {
      const tile = wordTilesHands.hand(hidden, owner).split(',')[0];
      const swap = wordTilesHands.resolve(position, `swap:${tile}`, hidden);
      expect('refusal' in swap).toBe(owner !== active);
    }
    position = present(rules.play(position, 'pass', '', []), 'pass').position;
  }
}

for (const [game, scores] of FINAL_SCORES)
  describe(game.label, () => {
    test('the clock queue is isolated by player count', () => {
      const capability = game.shared.capabilities.matchmaking;
      expect(capability?.namespace).toBe(game.shared.id + '/');
      expect(capability?.clockChoices).toBe(true);
      expect(game.shared.turnGame.rules.sides?.length).toBe(scores.length);
    });
    test('the known victory ends with the hand-worked scores', () => {
      const { position } = playVictory(game);
      expect(decodePosition(position)?.scores).toEqual(scores);
      expect(decodePosition(position)?.ended).toBe('scoreless');
    });

    test('each seat gets a timeout notice and only the current rack can exchange', () => {
      checkRackExchanges(game);
    });

    test('a timed record keeps every player and move without any private rack', () => {
      const { position, history, hidden } = playVictory(game);
      const sides = gameSides(game.shared.turnGame.rules);
      const record = present(
        game.shared.capabilities.history,
        'history'
      ).record;
      const participants = sides.map((name) => ({ name, rating: null }));
      const text = record(position, history, {
        participants,
        outcome: 'white',
        reason: 'six scoreless turns',
        timeControl: { minutes: 3, incrementSeconds: 2, daysPerMove: 0 },
      });
      expect(game.readRecord?.(text)).toMatchObject({
        participants: [...sides],
        moves: [...game.fixtures.firstSideVictoryLabels],
        clockChoice: '3+2',
        result: 'white',
      });
      expect(text).not.toContain('"bag"');
      const deal = present(game.fixtures.knownDeal, 'known deal');
      for (const side of sides) {
        expect(text).not.toContain(wordTilesHands.hand(deal.hidden, side));
        expect(text).not.toContain(wordTilesHands.hand(hidden, side));
      }
    });
  });
