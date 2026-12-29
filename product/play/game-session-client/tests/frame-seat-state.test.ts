import { expect, test } from 'bun:test';
import { frameSeatState } from '@product/game-session-client/use-frame-seats';

const seenByAlice = { myId: () => 'alice', awaySince: () => 1_000 };

// regression: own-seat-says-away
test('a player reads that the other person is away, never that they are themselves', () => {
  const away = (person: string) =>
    frameSeatState(seenByAlice, false, { kind: 'person', person })?.kind;
  expect(away('bob')).toBe('reconnecting');
  expect(away('alice')).toBeUndefined();
});

test('a player who is out reads so on every seat, their own too', () => {
  for (const person of ['alice', 'bob'])
    expect(
      frameSeatState(seenByAlice, true, { kind: 'person', person })?.kind
    ).toBe('out');
});

test('a bot is never away', () => {
  expect(
    frameSeatState(seenByAlice, false, { kind: 'bot', person: '' })
  ).toBeNull();
});
