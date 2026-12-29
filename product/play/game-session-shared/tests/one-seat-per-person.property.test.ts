import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import type { GameSession } from '@product/game-session-shared/game-session-state';
import fc from 'fast-check';
import { fourSeatRoom, PEOPLE } from './four-seat-room';

const seat = {
  side: fc.constantFrom('white', 'black', 'red', 'blue'),
} as const;

const seatChange = fc.oneof<fc.Arbitrary<GameSessionInput>[]>(
  fc.record({
    operation: fc.constantFrom(
      'take',
      'claim',
      'accept',
      'decline',
      'release',
      'open',
      'close'
    ),
    ...seat,
  }),
  fc.record({
    operation: fc.constant('invite'),
    person: fc.constantFrom(...PEOPLE),
    ...seat,
  }),
  fc.constant({ operation: 'swap' })
);

function seatedPeople(game: GameSession): readonly string[] {
  return game.sides
    .map((side) => game[side].person)
    .filter((person) => person !== '');
}

test('no order of seat changes gives one person two seats, and a refused one changes nothing', async () => {
  await assertProperty(
    'one seat per person',
    fc.property(
      fc.array(fc.tuple(fc.constantFrom(...PEOPLE), seatChange), {
        maxLength: 30,
      }),
      (changes) => {
        const room = fourSeatRoom();
        room.send('alice', { operation: 'create', mode: 'vs-human' });
        for (const [actor, change] of changes) {
          const before = room.current();
          const { ok } = room.send(actor, change);
          const people = seatedPeople(room.current());
          expect(new Set(people).size).toBe(people.length);
          if (!ok) expect(room.current()).toEqual(before);
          if (
            ok &&
            (change.operation === 'take' || change.operation === 'claim')
          )
            expect(room.current()[change.side]).toEqual({
              kind: 'person',
              person: actor,
            });
        }
      }
    )
  );
});
