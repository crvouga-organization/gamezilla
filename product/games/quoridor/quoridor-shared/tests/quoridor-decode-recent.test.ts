// @io-wall-ok clock
import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  decodeQuoridor,
  encodeQuoridor,
  newQuoridor,
  playQuoridor,
  replayQuoridor,
} from '@product/quoridor-shared/quoridor';
import {
  type Quoridor,
  quoridorCellName,
} from '@product/quoridor-shared/quoridor-geometry';
import { pawnMoves } from '@product/quoridor-shared/quoridor-movement';

function longHillGame(moves: number): readonly string[] {
  const positions: string[] = [];
  let game: Quoridor = newQuoridor('hill');
  positions.push(encodeQuoridor(game));
  for (let move = 0; move < moves; move += 1) {
    const next = pawnMoves(game)
      .map((cell) => quoridorCellName(cell, game.size))
      .map((action) => present(playQuoridor(game, action), 'a legal step'))
      .find((played) => played.winner === null);
    if (next === undefined) break;
    game = next;
    positions.push(encodeQuoridor(game));
  }
  return positions;
}

function replayed(position: string): Quoridor {
  const [, , mode, actions] = position.split(':');
  return replayQuoridor(
    mode === 'hill' ? 'hill' : 'classic',
    actions === '' || actions === undefined ? [] : actions.split(',')
  );
}

// regression: quoridor-decode-replays-the-whole-history
test('decoding each position of a long game in turn stays fast and agrees with replaying it', () => {
  const positions = longHillGame(3_000);
  expect(positions.length).toBeGreaterThan(2_000);
  const startedAt = performance.now();
  for (const position of positions) {
    decodeQuoridor(position);
    decodeQuoridor(position);
  }
  expect(performance.now() - startedAt).toBeLessThan(2_000);
  for (const position of [positions[0], positions[1], positions.at(-1)])
    expect(decodeQuoridor(present(position, 'a position'))).toEqual(
      replayed(present(position, 'a position'))
    );
});

test('a position decoded out of turn or after an illegal last action is read from its whole history', () => {
  const positions = longHillGame(40);
  const late = present(positions[30], 'a late position');
  const early = present(positions[5], 'an early position');
  expect(decodeQuoridor(late)).toEqual(replayed(late));
  expect(decodeQuoridor(early)).toEqual(replayed(early));
  const known = present(positions[10], 'a known position');
  decodeQuoridor(known);
  expect(() => decodeQuoridor(`${known},a1`)).toThrow(
    'Invalid Quoridor action history'
  );
});
