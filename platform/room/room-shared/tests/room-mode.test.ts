import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import {
  DEFAULT_OPTIMIZATION_FLAGS,
  DIRECT_PLAY_ENABLED_BY_DEFAULT,
  defaultServerRoomMode,
  type RoomClockPolicy,
  type RoomDurabilityMode,
  type RoomModeConfig,
  type RoomRelationshipFact,
  type RoomStakes,
  type RoomTransportMode,
  type RoomVisibility,
  resolveEffectiveRoomMode,
  resolveUnknownRoomMode,
} from '@platform/room-shared/room-mode';
import { assertRoomModuleName } from '@platform/room-shared/types';
import fc from 'fast-check';

const MODULE = assertRoomModuleName('chess-match');

const modeConfigArb: fc.Arbitrary<RoomModeConfig> = fc.record({
  moduleName: fc.constant(MODULE),
  stakes: fc.constantFrom<RoomStakes>('casual', 'rated'),
  visibility: fc.constantFrom<RoomVisibility>('open-info', 'hidden-info'),
  clock: fc.constantFrom<RoomClockPolicy>(
    { kind: 'untimed' },
    { kind: 'daily' },
    { kind: 'timed', authoritative: 'server' }
  ),
  durability: fc.constantFrom<RoomDurabilityMode>(
    'server-full',
    'server-grouped',
    'server-end-only'
  ),
  transport: fc.constantFrom<RoomTransportMode>(
    'server',
    'direct',
    'relayed',
    'nearby-offline'
  ),
  participants: fc.record({
    relationship: fc.constantFrom<RoomRelationshipFact>(
      'verified-unblocked-friends',
      'stranger'
    ),
    relayOnlyRequested: fc.boolean(),
  }),
  optimizations: fc.record({
    lazySetup: fc.boolean(),
    movesOnlyFrames: fc.boolean(),
    lazyClocks: fc.boolean(),
    wavePairing: fc.boolean(),
    clientCheckedEndReplay: fc.boolean(),
  }),
  directPlayEnabled: fc.option(fc.boolean(), { nil: undefined }),
});

test('direct play is strictly disabled by default', () => {
  expect(DIRECT_PLAY_ENABLED_BY_DEFAULT).toBe(false);
  const baseline = resolveEffectiveRoomMode(defaultServerRoomMode(MODULE));
  expect(baseline.transport).toBe('server');
  expect(baseline.iceTransportPolicy).toBe('none');
  expect(baseline.directPlayAllowed).toBe(false);
});

test('casual unblocked friends can enter direct mode only when explicitly enabled', () => {
  const config: RoomModeConfig = {
    moduleName: MODULE,
    stakes: 'casual',
    visibility: 'open-info',
    clock: { kind: 'untimed' },
    durability: 'server-grouped',
    transport: 'direct',
    participants: {
      relationship: 'verified-unblocked-friends',
      relayOnlyRequested: false,
    },
    optimizations: DEFAULT_OPTIMIZATION_FLAGS,
  };
  const off = resolveEffectiveRoomMode(config);
  expect(off.transport).toBe('server');
  expect(off.iceTransportPolicy).toBe('none');
  expect(off.directPlayAllowed).toBe(false);

  const on = resolveEffectiveRoomMode({ ...config, directPlayEnabled: true });
  expect(on.transport).toBe('direct');
  expect(on.iceTransportPolicy).toBe('all');
  expect(on.directPlayAllowed).toBe(true);
});

test('property: rated, hidden-info, timed, and disabled rooms never allow direct play', () => {
  assertProperty(
    'rated-hidden-timed-disabled-server-only',
    fc.property(modeConfigArb, (cfg) => {
      const eff = resolveEffectiveRoomMode(cfg);
      if (cfg.stakes === 'rated') {
        expect(eff.transport).toBe('server');
        expect(eff.iceTransportPolicy).toBe('none');
        expect(eff.directPlayAllowed).toBe(false);
        expect(eff.durability).not.toBe('server-end-only');
      }
      if (cfg.visibility === 'hidden-info') {
        expect(eff.transport).toBe('server');
        expect(eff.iceTransportPolicy).toBe('none');
        expect(eff.durability).toBe('server-full');
        expect(eff.directPlayAllowed).toBe(false);
      }
      if (cfg.clock.kind === 'timed') {
        expect(eff.transport).toBe('server');
        expect(eff.iceTransportPolicy).toBe('none');
        expect(eff.directPlayAllowed).toBe(false);
      }
      if (cfg.directPlayEnabled !== true) {
        expect(eff.directPlayAllowed).toBe(false);
        expect(eff.iceTransportPolicy).toBe('none');
      }
    }),
    { numRuns: 250 }
  );
});

test('property: strangers and relay-only participants never resolve to direct transport', () => {
  assertProperty(
    'stranger-relay-only-no-direct',
    fc.property(modeConfigArb, (cfg) => {
      const eff = resolveEffectiveRoomMode(cfg);
      const restricted =
        cfg.participants.relationship !== 'verified-unblocked-friends' ||
        cfg.participants.relayOnlyRequested;
      if (restricted) {
        expect(eff.transport).not.toBe('direct');
        expect(eff.iceTransportPolicy).not.toBe('all');
      }
      if (eff.transport === 'relayed') {
        expect(eff.iceTransportPolicy).toBe('relay');
      }
      if (eff.transport === 'direct') {
        expect(eff.iceTransportPolicy).toBe('all');
        expect(eff.stakes).toBe('casual');
        expect(eff.visibility).toBe('open-info');
        expect(eff.clock.kind).not.toBe('timed');
      }
    }),
    { numRuns: 250 }
  );
});

test('malformed runtime fields fail closed to server and stranger', () => {
  const eff = resolveUnknownRoomMode({
    moduleName: MODULE,
    stakes: 'corrupted-stakes',
    visibility: 'unknown-visibility',
    clock: { kind: 'bogus' },
    durability: 'server-end-only',
    transport: 'direct',
    participants: {
      relationship: 'stale-cache-friend',
      relayOnlyRequested: undefined,
    },
    optimizations: DEFAULT_OPTIMIZATION_FLAGS,
    directPlayEnabled: true,
  });
  expect(eff.stakes).toBe('casual');
  expect(eff.visibility).toBe('hidden-info');
  expect(eff.clock).toEqual({ kind: 'timed', authoritative: 'server' });
  expect(eff.relationship).toBe('stranger');
  expect(eff.relayOnlyRequested).toBe(true);
  expect(eff.durability).toBe('server-full');
  expect(eff.transport).toBe('server');
  expect(eff.iceTransportPolicy).toBe('none');
  expect(eff.directPlayAllowed).toBe(false);
});
