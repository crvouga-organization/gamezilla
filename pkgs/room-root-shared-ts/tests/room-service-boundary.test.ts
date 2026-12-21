import { expect, test } from 'bun:test';
import {
  CancelScheduleEffect,
  ROOM_PRESENCE_IDENTITY,
  ROOM_SCHEDULER_IDENTITY,
  ScheduleEffect,
} from '@pkgs/room-root-shared-ts/builtin';
import {
  cacheWasInvalidated,
  RoomCacheInvalidated,
} from '@pkgs/room-root-shared-ts/cache-invalidation';
import {
  entriesFor,
  privateEntryView,
  RoomEventWithheld,
} from '@pkgs/room-root-shared-ts/private-events';
import { eraseRoomIdentity } from '@pkgs/room-root-shared-ts/room-service';
import {
  isReservedRoomIdentity,
  ROOM_SERVICE_GRANT,
  ROOM_SERVICE_IDENTITY,
  withoutServiceGrant,
} from '@pkgs/room-root-shared-ts/service-identity';
import type { LogEntry, RoomEvent } from '@pkgs/room-root-shared-ts/types';

test('participant grants cannot carry privileged service roles across a room boundary', () => {
  for (const identity of [
    ROOM_SCHEDULER_IDENTITY,
    ROOM_PRESENCE_IDENTITY,
    ROOM_SERVICE_IDENTITY,
  ])
    expect(isReservedRoomIdentity(identity)).toBe(true);
  expect(isReservedRoomIdentity('player')).toBe(false);
  const grants = Object.freeze([
    ROOM_SERVICE_GRANT,
    'play',
    ROOM_SERVICE_GRANT,
    'spectate',
  ]);
  const cleaned = withoutServiceGrant(grants);
  expect(cleaned).toEqual(['play', 'spectate']);
  expect(withoutServiceGrant(cleaned)).toEqual(cleaned);
});

test('scheduler payloads require a valid time, message and nonempty schedule ID', () => {
  const timer = {
    id: 'match-clock',
    at: 0,
    payload: { type: 'match/timeout', payload: { turn: 3 } },
  };
  expect(ScheduleEffect.validatePayload(timer)).toBe(true);
  expect(CancelScheduleEffect.validatePayload({ id: timer.id })).toBe(true);
  for (const id of ['', null, undefined, 3]) {
    expect(CancelScheduleEffect.validatePayload({ id })).toBe(false);
    expect(ScheduleEffect.validatePayload({ ...timer, id })).toBe(false);
  }
  for (const at of [-1, 0.25, Infinity, Number.NaN, '1'])
    expect(ScheduleEffect.validatePayload({ ...timer, at })).toBe(false);
  for (const payload of [null, undefined, {}, { type: 'bad' }]) {
    expect(ScheduleEffect.validatePayload(payload)).toBe(false);
    expect(ScheduleEffect.validatePayload({ ...timer, payload })).toBe(false);
  }
});

test('room erasure replaces nested participant keys and event identities without changing the original log', () => {
  const original = {
    seats: { 'account-17': { opponent: 'account-2', wins: 4 } },
    log: [
      'account-17:move:account-17',
      [null, true, 'account-17'],
      'account-2',
    ],
  };
  const request = { identity: 'account-17', replacement: 'retired' };
  const erased = eraseRoomIdentity<Record<string, unknown>>(original, request);
  expect(erased).toEqual({
    seats: { retired: { opponent: 'account-2', wins: 4 } },
    log: ['retired:move:retired', [null, true, 'retired'], 'account-2'],
  });
  expect(eraseRoomIdentity(erased, request)).toEqual(erased);
  expect(original.seats['account-17'].wins).toBe(4);
  expect(original.log[0]).toBe('account-17:move:account-17');
  for (const change of [{ identity: '' }, { replacement: '' }])
    expect(() =>
      eraseRoomIdentity(original, { ...request, ...change })
    ).toThrow('empty identity erasure');
});

test('room replay withholds private payloads by viewer and preserves cache invalidations and sequence numbers', () => {
  const entries: LogEntry[] = [
    { seq: 9, event: CancelScheduleEffect({ id: 'alice-clock' }) },
    { seq: 10, event: RoomCacheInvalidated({}) },
    { seq: 11, event: CancelScheduleEffect({ id: 'bob-clock' }) },
    { seq: 12, event: CancelScheduleEffect({ id: 'server-clock' }) },
  ];
  const commands = {
    audience: (event: RoomEvent) => {
      if (!CancelScheduleEffect.is(event)) return null;
      return event.payload.id === 'server-clock'
        ? []
        : [event.payload.id.split('-')[0] ?? ''];
    },
  };
  const view = privateEntryView(commands, entries);
  if (!view) throw new Error('Missing private view');
  for (const viewer of ['alice', 'bob', 'visitor', 'alice']) {
    const result = view(viewer);
    expect(entriesFor(commands, entries, viewer)).toEqual(result);
    expect(result.map((e) => e.seq)).toEqual([9, 10, 11, 12]);
    expect(result.map((e) => RoomEventWithheld.is(e.event))).toEqual([
      viewer !== 'alice',
      false,
      viewer !== 'bob',
      true,
    ]);
    expect(cacheWasInvalidated(result)).toBe(true);
    expect(cacheWasInvalidated(result.slice(2))).toBe(false);
    expect(JSON.stringify(result)).not.toContain('server-clock');
    for (const participant of ['alice', 'bob'])
      expect(JSON.stringify(result).includes(participant + '-clock')).toBe(
        viewer === participant
      );
  }
  expect(entriesFor({}, entries, 'observer')).toBe(entries);
  expect(privateEntryView(commands, entries.slice(1, 2))).toBeNull();
  expect(entries.every((e) => !RoomEventWithheld.is(e.event))).toBe(true);
});
