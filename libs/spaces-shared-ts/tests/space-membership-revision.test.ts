import { expect, test } from 'bun:test';
import { MemberLeft } from '@libs/spaces-shared-ts/space-log-messages';
import { spaceSeatMemberIds } from '@libs/spaces-shared-ts/space-members-messages';
import { createSpaceModule } from '@libs/spaces-shared-ts/space-module';
import { ApplySpaceMembership } from '@libs/spaces-shared-ts/space-service-command';
import { ROOM_SERVICE_IDENTITY } from '@pkgs/room-root-shared-ts/service-identity';
import { assertRoomModuleName } from '@pkgs/room-root-shared-ts/types';

type Change = Parameters<typeof ApplySpaceMembership>[0];

function openRoom() {
  const module = createSpaceModule(assertRoomModuleName('space'), [], {
    now: () => 0,
    random: () => 0.5,
    authority: true,
  });
  const room = { state: module.initial(), departuresTold: 0, commands: 0 };
  return {
    apply: (change: Omit<Change, 'memberId'>): boolean => {
      room.commands += 1;
      const result = module.decide(
        room.state,
        {
          id: `change-${String(room.commands)}`,
          ts: 0,
          payload: ApplySpaceMembership({ memberId: 'bob', ...change }),
        },
        ROOM_SERVICE_IDENTITY
      );
      if (!result.ok) return false;
      room.departuresTold += result.events.filter(MemberLeft.is).length;
      room.state = result.events.reduce(module.reduce, room.state);
      return true;
    },
    seated: () => spaceSeatMemberIds(room.state),
    departuresTold: () => room.departuresTold,
  };
}

const HISTORY: readonly Omit<Change, 'memberId'>[] = [
  { change: 'joined', revision: 1 },
  { change: 'left', revision: 2 },
  { change: 'joined', revision: 3 },
  { change: 'left', revision: 4 },
];

function ordersOf<T>(items: readonly T[]): readonly (readonly T[])[] {
  return items.reduce<readonly (readonly T[])[]>(
    (orders, item) =>
      orders.flatMap((order) =>
        Array.from({ length: order.length + 1 }, (_, place) =>
          order.toSpliced(place, 0, item)
        )
      ),
    [[]]
  );
}

test.each([3, 4])(
  'the newest of %p changes decides who is seated, whatever order they arrive in',
  (count) => {
    for (const order of ordersOf(HISTORY.slice(0, count))) {
      const room = openRoom();
      for (const change of order) room.apply(change);
      expect(room.seated()).toEqual(count === 3 ? ['bob'] : []);
    }
  }
);

test('a departure that was taken back is not told to anybody', () => {
  const room = openRoom();
  room.apply({ change: 'joined', revision: 3 });
  expect(room.apply({ change: 'left', revision: 2 })).toBe(false);
  expect(room.departuresTold()).toBe(0);
});

test('a change without a revision is applied, as before rooms knew revisions', () => {
  const room = openRoom();
  room.apply({ change: 'joined', revision: 3 });
  expect(room.apply({ change: 'left' })).toBe(true);
  expect(room.seated()).toEqual([]);
});

test('a stopped space seats nobody, whatever arrives later', () => {
  const room = openRoom();
  room.apply({ change: 'stopped' });
  expect(room.apply({ change: 'joined' })).toBe(false);
  expect(room.apply({ change: 'joined', revision: 9 })).toBe(false);
  expect(room.seated()).toEqual([]);
});

test.each([-1, 1.5, '3'])('%p is no revision', (revision) => {
  expect(
    ApplySpaceMembership.validatePayload({
      memberId: 'bob',
      change: 'left',
      revision,
    })
  ).toBe(false);
});
