import { expect, test } from 'bun:test';
import type { Message } from '@platform/message-shared/message';
import {
  assertRoomModuleName,
  type RoomState,
} from '@platform/room-shared/types';
import {
  MemberJoined,
  MemberLeft,
} from '@product/spaces-shared/space-log-messages';
import {
  SpaceMembersRoomAttr,
  SpaceSeatJoined,
  SpaceSeatLeft,
} from '@product/spaces-shared/space-members-messages';
import { createSpaceModule } from '@product/spaces-shared/space-module';

const space = createSpaceModule(assertRoomModuleName('space'), [], {
  now: () => 0,
  random: () => 0,
  authority: true,
});

function after(...events: readonly Message[]): RoomState {
  return events.reduce(space.reduce, space.initial());
}

const arrived = (state: RoomState) => SpaceMembersRoomAttr.arrived.from(state);

test('a seat alone is no arrival, the announcement is', () => {
  const seated = after(SpaceSeatJoined({ memberId: 'bob' }));
  expect(arrived(seated)).toEqual({});
  expect(
    arrived(space.reduce(seated, MemberJoined({ memberId: 'bob' })))
  ).toEqual({ bob: true });
});

test.each([
  ['their seat goes', SpaceSeatLeft({ memberId: 'bob' })],
  ['they leave', MemberLeft({ memberId: 'bob' })],
])(
  'somebody can arrive again once %s, and nobody else is touched',
  (_how, going) => {
    const both = [
      MemberJoined({ memberId: 'alice' }),
      MemberJoined({ memberId: 'bob' }),
    ];
    expect(arrived(after(...both, going))).toEqual({ alice: true });
    expect(
      arrived(after(...both, going, MemberJoined({ memberId: 'bob' })))
    ).toEqual({ alice: true, bob: true });
  }
);
