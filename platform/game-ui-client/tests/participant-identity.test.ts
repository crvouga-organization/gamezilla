import { expect, test } from 'bun:test';
import { type Participant, participantLook } from '../src/game-seat-swatch';

const sides = ['white', 'black', 'red', 'blue'] as const;
const forGame = (gameId: string) => (side: Participant['side']) =>
  participantLook({ gameId, side });
// regression: connect-four-seat-swatch-mismatch
test('each seat shares its identity with the corresponding disc', () => {
  const look = forGame('connect-four');
  expect(look('white')).toEqual({ color: 'disc-one', mark: '●' });
  expect(look('black')).toEqual({ color: 'disc-two', mark: '◆' });
});
// regression: quoridor-seat-chip-disagrees-with-pawn
test('the pawn identity follows the same seat across boards', () => {
  for (const gameId of ['quoridor', 'quoridor-hill']) {
    const look = forGame(gameId);
    expect(look('white')).toEqual({ color: 'pawn-one', mark: '●' });
    expect(look('black')).toEqual({ color: 'pawn-two', mark: '◆' });
    expect(look('red')).toEqual({ color: 'pawn-three', mark: '▲' });
    expect(look('blue')).toEqual({ color: 'pawn-four', mark: '■' });
  }
});
// regression: light-cycles-marker-unmatched
test('each rider is identified by their own trail and initial', () => {
  for (const gameId of ['light-cycles', 'light-cycles-3', 'light-cycles-4']) {
    const look = forGame(gameId);
    expect(sides.map((side) => look(side).color)).toEqual([
      'trail-one',
      'trail-two',
      'trail-three',
      'trail-four',
    ]);
    expect(sides.map((side) => look(side).mark)).toEqual(['C', 'E', 'N', 'V']);
  }
});
test.each([
  'chess',
  'connect-four',
  'quoridor',
  'quoridor-hill',
  'pong',
  'battleship',
  'light-cycles',
  'hearts',
  'word-tiles',
  'word-tiles-3',
  'word-tiles-4',
  'other',
])('%s has deterministic distinguishable sides', (gameId) => {
  const look = forGame(gameId);
  const identities = sides.map(look);
  expect(sides.map(look)).toEqual(identities);
  expect(new Set(identities.map((entry) => JSON.stringify(entry))).size).toBe(
    sides.length
  );
});
