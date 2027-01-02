import { expect, test } from 'bun:test';
import {
  parseRoomModuleName,
  ROOM_ERROR_TYPE,
} from '@platform/room-shared/types';
import {
  SpaceDeviceControlChanged,
  SpaceDeviceRosterChanged,
} from '@product/spaces-device-shared/space-device-state';
import { ActivityNoted } from '@product/spaces-shared/space-activity';
import { MemberJoined } from '@product/spaces-shared/space-log-messages';
import {
  SpaceAwayChanged,
  SpaceHostObserved,
  SpaceMembersRoomAttr,
} from '@product/spaces-shared/space-members-messages';
import { createSpaceModule } from '@product/spaces-shared/space-module';
import {
  MarkQuiet,
  memberIsIdle,
  QuietMarked,
  SpaceQuietRoomAttr,
  spaceQuietCommandRouter,
} from '@product/spaces-shared/space-quiet';

test('a person is idle only when every device they are looking from is quiet', () => {
  expect(memberIsIdle({}, [])).toBe(false);
  expect(memberIsIdle({ phone: true }, ['phone'])).toBe(true);
  expect(memberIsIdle({ phone: true }, ['phone', 'computer'])).toBe(false);
  expect(memberIsIdle({ phone: true }, ['away:phone'])).toBe(false);
  expect(memberIsIdle({ computer: true }, ['away:phone', 'computer'])).toBe(
    true
  );
});

test('MarkQuiet emits no event when the device quiet state is unchanged', () => {
  const ctx = {
    identity: 'alice',
    ts: 1_000,
    commandId: 'q-1',
    random: () => 0.5,
    authority: true,
  };
  const fallback = () => ({
    ok: false as const,
    error: { type: ROOM_ERROR_TYPE.invalidCommand, reason: 'unhandled' },
  });
  const unquietNoop = spaceQuietCommandRouter.dispatch(
    {},
    ctx,
    MarkQuiet({ clientId: 'phone', quiet: false }),
    fallback
  );
  expect(unquietNoop).toEqual({ ok: true, events: [] });

  const mark = spaceQuietCommandRouter.dispatch(
    {},
    ctx,
    MarkQuiet({ clientId: 'phone', quiet: true }),
    fallback
  );
  expect(mark).toEqual({
    ok: true,
    events: [QuietMarked({ clientId: 'phone', quiet: true })],
  });

  const duplicate = spaceQuietCommandRouter.dispatch(
    SpaceQuietRoomAttr.quiet({ phone: true }),
    ctx,
    MarkQuiet({ clientId: 'phone', quiet: true }),
    fallback
  );
  expect(duplicate).toEqual({ ok: true, events: [] });
});

test('space module groupedSaves waits for ephemeral presence events and falls back to seated keepers', () => {
  const moduleName = parseRoomModuleName('space');
  if (moduleName === null) throw new Error('expected space module name');
  const mod = createSpaceModule(moduleName, [], {
    now: () => 1_000,
    random: () => 0.5,
    authority: true,
  });
  expect(mod.groupedSaves).toBeDefined();
  const grouped = mod.groupedSaves;
  expect(grouped?.mayWait(QuietMarked({ clientId: 'c1', quiet: true }))).toBe(
    true
  );
  expect(grouped?.mayWait(ActivityNoted({ clientId: 'c1', at: 1_000 }))).toBe(
    true
  );
  expect(grouped?.mayWait(SpaceAwayChanged({ away: { bob: 1_000 } }))).toBe(
    true
  );
  expect(
    grouped?.mayWait(
      SpaceDeviceRosterChanged({ roster: [{ id: 'alice', clientId: 'c1' }] })
    )
  ).toBe(true);
  expect(grouped?.mayWait(MemberJoined({ memberId: 'bob' }))).toBe(true);
  expect(grouped?.mayWait(SpaceHostObserved({ memberId: 'alice' }))).toBe(
    false
  );
  expect(
    grouped?.mayWait(
      SpaceDeviceControlChanged({
        memberId: 'alice',
        clientId: 'c1',
        token: 't1',
      })
    )
  ).toBe(false);

  const state = SpaceMembersRoomAttr.seats({
    bob: { joinedAt: '2027-01-01T00:00:00.000Z' },
    alice: { joinedAt: '2027-01-01T00:00:00.000Z' },
  });
  expect(grouped?.keepers(state)).toEqual(['alice', 'bob']);

  const withRoster = mod.reduce(
    state,
    SpaceDeviceRosterChanged({
      roster: [
        { id: 'alice', clientId: 'dev-a' },
        { id: 'bob', clientId: 'away:dev-b' },
        { id: 'carol', clientId: 'dev-c' },
      ],
    })
  );
  expect(SpaceMembersRoomAttr.arrived.from(withRoster)).toEqual({
    alice: true,
  });
});
