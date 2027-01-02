import { assert } from '@platform/assert-shared/singleton';
import { assertRoomModuleName, type RoomModuleName } from './types';

export type RoomStakes = 'casual' | 'rated';

export type RoomVisibility = 'open-info' | 'hidden-info';

export type RoomClockPolicy =
  | { readonly kind: 'untimed' }
  | { readonly kind: 'daily' }
  | { readonly kind: 'timed'; readonly authoritative: 'server' };

export type RoomRelationshipFact = 'verified-unblocked-friends' | 'stranger';

export type RoomDurabilityMode =
  | 'server-full'
  | 'server-grouped'
  | 'server-end-only';

export type RoomTransportMode =
  | 'server'
  | 'direct'
  | 'relayed'
  | 'nearby-offline';

export type EffectiveIcePolicy = 'none' | 'all' | 'relay';

export type RoomOptimizationFlags = {
  readonly lazySetup: boolean;
  readonly movesOnlyFrames: boolean;
  readonly lazyClocks: boolean;
  readonly wavePairing: boolean;
  readonly clientCheckedEndReplay: boolean;
};

export type RoomParticipantPolicy = {
  readonly relationship: RoomRelationshipFact;
  readonly relayOnlyRequested: boolean;
};

export type RoomModeConfig = {
  readonly moduleName: RoomModuleName;
  readonly stakes: RoomStakes;
  readonly visibility: RoomVisibility;
  readonly clock: RoomClockPolicy;
  readonly durability: RoomDurabilityMode;
  readonly transport: RoomTransportMode;
  readonly participants: RoomParticipantPolicy;
  readonly optimizations: RoomOptimizationFlags;
  readonly directPlayEnabled?: boolean | undefined;
};

export type EffectiveRoomMode = {
  readonly moduleName: RoomModuleName;
  readonly stakes: RoomStakes;
  readonly visibility: RoomVisibility;
  readonly clock: RoomClockPolicy;
  readonly relationship: RoomRelationshipFact;
  readonly relayOnlyRequested: boolean;
  readonly durability: RoomDurabilityMode;
  readonly transport: RoomTransportMode;
  readonly iceTransportPolicy: EffectiveIcePolicy;
  readonly directPlayAllowed: boolean;
  readonly optimizations: RoomOptimizationFlags;
};

export const DIRECT_PLAY_ENABLED_BY_DEFAULT = false as const;

export const DEFAULT_OPTIMIZATION_FLAGS: RoomOptimizationFlags = Object.freeze({
  lazySetup: false,
  movesOnlyFrames: false,
  lazyClocks: false,
  wavePairing: false,
  clientCheckedEndReplay: false,
});

export function defaultServerRoomMode(
  moduleName: RoomModuleName
): RoomModeConfig {
  assertRoomModuleName(moduleName);
  return {
    moduleName,
    stakes: 'rated',
    visibility: 'open-info',
    clock: { kind: 'untimed' },
    durability: 'server-grouped',
    transport: 'server',
    participants: {
      relationship: 'stranger',
      relayOnlyRequested: true,
    },
    optimizations: DEFAULT_OPTIMIZATION_FLAGS,
    directPlayEnabled: DIRECT_PLAY_ENABLED_BY_DEFAULT,
  };
}

function normalizeVisibility(raw: unknown): RoomVisibility {
  return raw === 'open-info' ? 'open-info' : 'hidden-info';
}

function normalizeClock(raw: unknown): RoomClockPolicy {
  if (raw === null || typeof raw !== 'object') {
    return { kind: 'timed', authoritative: 'server' };
  }
  const kind = Reflect.get(raw, 'kind');
  if (kind === 'untimed') return { kind: 'untimed' };
  if (kind === 'daily') return { kind: 'daily' };
  return { kind: 'timed', authoritative: 'server' };
}

function normalizeRelationship(raw: unknown): RoomRelationshipFact {
  return raw === 'verified-unblocked-friends'
    ? 'verified-unblocked-friends'
    : 'stranger';
}

function normalizeDurability(
  raw: unknown,
  visibility: RoomVisibility,
  isKnownCasual: boolean
): RoomDurabilityMode {
  if (visibility === 'hidden-info') return 'server-full';
  if (raw === 'server-full') return 'server-full';
  if (raw === 'server-end-only' && isKnownCasual) return 'server-end-only';
  return 'server-grouped';
}

function resolveTransport(args: {
  readonly requested: unknown;
  readonly isKnownCasual: boolean;
  readonly visibility: RoomVisibility;
  readonly clock: RoomClockPolicy;
  readonly relationship: RoomRelationshipFact;
  readonly relayOnlyRequested: boolean;
  readonly directPlayEnabled: boolean;
}): {
  readonly transport: RoomTransportMode;
  readonly iceTransportPolicy: EffectiveIcePolicy;
} {
  if (
    !args.isKnownCasual ||
    args.visibility === 'hidden-info' ||
    args.clock.kind === 'timed'
  ) {
    return { transport: 'server', iceTransportPolicy: 'none' };
  }
  if (args.requested === 'nearby-offline') {
    return { transport: 'nearby-offline', iceTransportPolicy: 'none' };
  }
  if (!args.directPlayEnabled) {
    return { transport: 'server', iceTransportPolicy: 'none' };
  }
  if (args.requested === 'direct') {
    const friendsDirect =
      args.relationship === 'verified-unblocked-friends' &&
      !args.relayOnlyRequested;
    return friendsDirect
      ? { transport: 'direct', iceTransportPolicy: 'all' }
      : { transport: 'relayed', iceTransportPolicy: 'relay' };
  }
  if (args.requested === 'relayed') {
    return { transport: 'relayed', iceTransportPolicy: 'relay' };
  }
  return { transport: 'server', iceTransportPolicy: 'none' };
}

function resolveOptimizations(
  raw: unknown,
  casualOpenUntimed: boolean
): RoomOptimizationFlags {
  const rec = raw !== null && typeof raw === 'object' ? raw : {};
  return {
    lazySetup: Reflect.get(rec, 'lazySetup') === true,
    movesOnlyFrames: Reflect.get(rec, 'movesOnlyFrames') === true,
    lazyClocks: Reflect.get(rec, 'lazyClocks') === true,
    wavePairing: Reflect.get(rec, 'wavePairing') === true,
    clientCheckedEndReplay:
      casualOpenUntimed && Reflect.get(rec, 'clientCheckedEndReplay') === true,
  };
}

function parseParticipants(raw: unknown): RoomParticipantPolicy {
  const participants = raw !== null && typeof raw === 'object' ? raw : {};
  return {
    relationship: normalizeRelationship(
      Reflect.get(participants, 'relationship')
    ),
    relayOnlyRequested:
      Reflect.get(participants, 'relayOnlyRequested') !== false,
  };
}

function assertEffectiveModeInvariants(mode: EffectiveRoomMode): void {
  assert.ok(
    !(mode.stakes === 'rated' && mode.directPlayAllowed),
    'rated rooms must never allow direct play'
  );
  assert.ok(
    !(
      (mode.relationship === 'stranger' || mode.relayOnlyRequested) &&
      mode.transport === 'direct'
    ),
    'strangers or relay-only participants must never use direct transport'
  );
}

export function resolveUnknownRoomMode(raw: unknown): EffectiveRoomMode {
  assert.ok(
    raw !== null && typeof raw === 'object',
    'resolveUnknownRoomMode requires an object'
  );
  const rawModuleName = Reflect.get(raw, 'moduleName');
  assert.string(rawModuleName, 'room mode requires string moduleName');
  const moduleName = assertRoomModuleName(rawModuleName);
  const rawStakes = Reflect.get(raw, 'stakes');
  const isKnownCasual = rawStakes === 'casual';
  const stakes: RoomStakes = rawStakes === 'rated' ? 'rated' : 'casual';
  const visibility = normalizeVisibility(Reflect.get(raw, 'visibility'));
  const clock = normalizeClock(Reflect.get(raw, 'clock'));
  const { relationship, relayOnlyRequested } = parseParticipants(
    Reflect.get(raw, 'participants')
  );
  const durability = normalizeDurability(
    Reflect.get(raw, 'durability'),
    visibility,
    isKnownCasual
  );
  const { transport, iceTransportPolicy } = resolveTransport({
    requested: Reflect.get(raw, 'transport'),
    isKnownCasual,
    visibility,
    clock,
    relationship,
    relayOnlyRequested,
    directPlayEnabled: Reflect.get(raw, 'directPlayEnabled') === true,
  });
  const mode: EffectiveRoomMode = {
    moduleName,
    stakes,
    visibility,
    clock,
    relationship,
    relayOnlyRequested,
    durability,
    transport,
    iceTransportPolicy,
    directPlayAllowed: transport === 'direct' || transport === 'relayed',
    optimizations: resolveOptimizations(
      Reflect.get(raw, 'optimizations'),
      isKnownCasual && visibility === 'open-info' && clock.kind !== 'timed'
    ),
  };
  assertEffectiveModeInvariants(mode);
  return mode;
}

export function resolveEffectiveRoomMode(
  config: RoomModeConfig
): EffectiveRoomMode {
  assert.defined(config, 'resolveEffectiveRoomMode requires a RoomModeConfig');
  return resolveUnknownRoomMode(config);
}
