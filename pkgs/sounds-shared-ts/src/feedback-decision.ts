import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  computeSemanticEffectiveVolume,
  semanticBusFor,
  semanticWeightFor,
} from './semantic-sound';
import type { SoundBus, SoundFamily, SoundThemeId } from './sound-presets';
import { type FeedbackEventId, type SoundId, sounds } from './sounds.generated';
import { clampUnitVolume } from './volume-curve';

export type FeedbackOrigin =
  | 'local'
  | 'remote'
  | 'echo'
  | 'hydrate'
  | 'reconnect'
  | 'rollback'
  | 'replay'
  | 'seek';

export type FeedbackOccurrence = {
  readonly event: FeedbackEventId;
  readonly atMs: number;
  readonly origin?: FeedbackOrigin | undefined;
  readonly actionId?: string | undefined;
  readonly intensity?: number | undefined;
  readonly confirmed?: boolean | undefined;
  readonly mergeKey?: string | undefined;
  readonly variantSlot?: number | undefined;
  readonly playbackRate?: number | undefined;
  readonly volumeMultiplier?: number | undefined;
};

export type FeedbackContext = {
  readonly theme?: SoundThemeId | undefined;
  readonly masterMuted: boolean;
  readonly masterVolume: number;
  readonly busMuted: Readonly<Record<SoundBus, boolean>>;
  readonly busVolume: Readonly<Record<SoundBus, number>>;
  readonly speechActive: boolean;
  readonly foreground: boolean;
  readonly reducedMotion?: boolean | undefined;
  readonly respectReducedMotion?: boolean | undefined;
  readonly canPlayCues?: boolean | undefined;
};

export type FeedbackReason =
  | 'played'
  | 'silent-event'
  | 'master-muted'
  | 'bus-muted'
  | 'zero-volume'
  | 'background'
  | 'reduced-motion'
  | 'audio-unavailable'
  | 'suppressed-origin'
  | 'unconfirmed-reward'
  | 'deduped-action'
  | 'cooldown'
  | 'trivial-intensity'
  | 'collision-merged'
  | 'polyphony-cap';

export type PlaybackCommand = {
  readonly kind: 'play' | 'start-ambience';
  readonly event: FeedbackEventId;
  readonly soundId: SoundId;
  readonly bus: SoundBus;
  readonly variantSlot: number;
  readonly playbackRate?: number | undefined;
  readonly url: string;
  readonly volume: number;
  readonly ducked: boolean;
  readonly loop: boolean;
};

export type ActiveVoice = {
  readonly soundId: SoundId;
  readonly bus: SoundBus;
  readonly priority: number;
  readonly startedAtMs: number;
  readonly endsAtMs: number;
};

export type FeedbackState = {
  readonly rngState: number;
  readonly seenActionIds: readonly string[];
  readonly lastVariantBySound: Readonly<Record<string, number>>;
  readonly lastPlayedAtBySound: Readonly<Record<string, number>>;
  readonly lastCollisionAtByKey: Readonly<Record<string, number>>;
  readonly activeVoices: readonly ActiveVoice[];
};

export type FeedbackDecision = {
  readonly nextState: FeedbackState;
  readonly commands: readonly PlaybackCommand[];
  readonly outcome: 'play' | 'skip';
  readonly reason: FeedbackReason;
  readonly soundId?: SoundId | undefined;
  readonly variantSlot?: number | undefined;
};

export const MAX_ACTION_DEDUP_WINDOW = 256;
export const MAX_GLOBAL_VOICES = 6;
export const COLLISION_MERGE_WINDOW_MS = 45;
export const MIN_AUDIBLE_INTENSITY = 0.08;

const SUPPRESSED_ORIGINS: ReadonlySet<FeedbackOrigin> = new Set<FeedbackOrigin>(
  ['echo', 'hydrate', 'reconnect', 'rollback', 'seek']
);

export function createFeedbackState(seed = 0x9e3779b9): FeedbackState {
  return {
    rngState: seed >>> 0 || 1,
    seenActionIds: [],
    lastVariantBySound: {},
    lastPlayedAtBySound: {},
    lastCollisionAtByKey: {},
    activeVoices: [],
  };
}

function nextSeededInt(state: number): {
  readonly nextState: number;
  readonly value: number;
} {
  let next = (state + 0x6d2b79f5) >>> 0;
  let mixed = Math.imul(next ^ (next >>> 15), 1 | next);
  mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
  const value = (mixed ^ (mixed >>> 14)) >>> 0;
  if (next === 0) next = 1;
  return { nextState: next, value };
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function recordActionId(
  existing: readonly string[],
  actionId: string | undefined
): readonly string[] {
  if (actionId === undefined || actionId.length === 0) return existing;
  if (existing.includes(actionId)) return existing;
  const next = [...existing, actionId];
  return next.length > MAX_ACTION_DEDUP_WINDOW
    ? next.slice(next.length - MAX_ACTION_DEDUP_WINDOW)
    : next;
}

function skipDecision(
  nextState: FeedbackState,
  reason: FeedbackReason,
  soundId?: SoundId
): FeedbackDecision {
  return {
    nextState,
    commands: [],
    outcome: 'skip',
    reason,
    ...(soundId === undefined ? {} : { soundId }),
  };
}

function checkLifecycleGates(
  family: SoundFamily<SoundId>,
  occurrence: FeedbackOccurrence,
  context: FeedbackContext
): FeedbackReason | null {
  const origin = occurrence.origin ?? 'local';
  if (SUPPRESSED_ORIGINS.has(origin)) return 'suppressed-origin';
  if (!context.foreground) return 'background';
  if (family.preset === 'reward' && occurrence.confirmed === false) {
    return 'unconfirmed-reward';
  }
  return null;
}

function checkMuteGates(
  bus: SoundBus,
  context: FeedbackContext
): FeedbackReason | null {
  if (context.masterMuted) return 'master-muted';
  if (context.busMuted[bus]) return 'bus-muted';
  if (context.canPlayCues === false) return 'audio-unavailable';
  const motionBlocked =
    context.respectReducedMotion === true &&
    context.reducedMotion === true &&
    bus !== 'effects';
  return motionBlocked ? 'reduced-motion' : null;
}

function checkContextGates(
  family: SoundFamily<SoundId>,
  bus: SoundBus,
  occurrence: FeedbackOccurrence,
  context: FeedbackContext
): FeedbackReason | null {
  return (
    checkLifecycleGates(family, occurrence, context) ??
    checkMuteGates(bus, context)
  );
}

function selectVariantIndex(
  state: FeedbackState,
  family: SoundFamily<SoundId>,
  explicitSlot?: number
): { readonly index: number; readonly rngState: number } {
  const count = family.variants.length;
  if (explicitSlot !== undefined) {
    const matched = family.variants.findIndex((v) => v.slot === explicitSlot);
    if (matched >= 0) return { index: matched, rngState: state.rngState };
  }
  if (count <= 1 || family.repeatPolicy === 'single') {
    return { index: 0, rngState: state.rngState };
  }
  assert.positiveInteger(
    count,
    'variant count must be positive when selecting among multiple variants'
  );
  const previous = state.lastVariantBySound[family.id];
  if (family.repeatPolicy === 'round-robin') {
    const nextIdx = previous === undefined ? 0 : (previous + 1) % count;
    return { index: nextIdx, rngState: state.rngState };
  }
  const drawn = nextSeededInt(state.rngState);
  let idx = drawn.value % count;
  if (previous !== undefined && idx === previous) {
    idx = (idx + 1) % count;
  }
  return { index: idx, rngState: drawn.nextState };
}

function admitVoice(
  active: readonly ActiveVoice[],
  candidate: ActiveVoice,
  maxSimultaneous: number
): readonly ActiveVoice[] | null {
  const sameFamily = active.filter((v) => v.soundId === candidate.soundId);
  if (sameFamily.length >= maxSimultaneous) return null;
  if (active.length < MAX_GLOBAL_VOICES) return [...active, candidate];
  let lowestIndex = -1;
  let lowestPriority = candidate.priority;
  let oldestStart = Number.POSITIVE_INFINITY;
  for (let i = 0; i < active.length; i += 1) {
    const voice = active[i];
    if (voice === undefined) continue;
    if (
      voice.priority < lowestPriority ||
      (voice.priority === lowestPriority && voice.startedAtMs < oldestStart)
    ) {
      lowestPriority = voice.priority;
      oldestStart = voice.startedAtMs;
      lowestIndex = i;
    }
  }
  if (lowestIndex < 0) return null;
  return [
    ...active.slice(0, lowestIndex),
    ...active.slice(lowestIndex + 1),
    candidate,
  ];
}

function trimBoundedMap(
  record: Readonly<Record<string, number>>,
  key: string,
  value: number,
  maxKeys = 128
): Readonly<Record<string, number>> {
  const keys = Object.keys(record);
  if (keys.length < maxKeys || Object.hasOwn(record, key)) {
    return { ...record, [key]: value };
  }
  const next: Record<string, number> = {};
  for (const k of keys.slice(keys.length - (maxKeys - 1))) {
    const existing = record[k];
    if (existing !== undefined) next[k] = existing;
  }
  next[key] = value;
  return next;
}

function computeEffectiveVolume(args: {
  readonly family: SoundFamily<SoundId>;
  readonly bus: SoundBus;
  readonly occurrence: FeedbackOccurrence;
  readonly context: FeedbackContext;
  readonly intensity: number;
}): number {
  return computeSemanticEffectiveVolume({
    event: args.occurrence.event,
    familyGain: args.family.gain,
    masterVolume: args.context.masterVolume,
    busVolume: args.context.busVolume[args.bus],
    speechActive: args.context.speechActive,
    intensity: args.intensity,
    multiplier: args.occurrence.volumeMultiplier,
  });
}

function checkTimingGates(
  state: FeedbackState,
  family: SoundFamily<SoundId>,
  occurrence: FeedbackOccurrence
): FeedbackReason | null {
  const intensity = clampUnit(occurrence.intensity ?? 1);
  if (intensity < MIN_AUDIBLE_INTENSITY) return 'trivial-intensity';
  if (occurrence.mergeKey !== undefined) {
    const prev = state.lastCollisionAtByKey[occurrence.mergeKey];
    if (
      prev !== undefined &&
      occurrence.atMs - prev < COLLISION_MERGE_WINDOW_MS
    ) {
      return 'collision-merged';
    }
  }
  const lastAt = state.lastPlayedAtBySound[family.id];
  if (
    lastAt !== undefined &&
    family.cooldownMs > 0 &&
    occurrence.atMs - lastAt < family.cooldownMs
  ) {
    return 'cooldown';
  }
  return null;
}

function buildNextFeedbackState(args: {
  readonly state: FeedbackState;
  readonly stateWithAction: FeedbackState;
  readonly familyId: SoundId;
  readonly variantIndex: number;
  readonly rngState: number;
  readonly occurrence: FeedbackOccurrence;
  readonly admitted: readonly ActiveVoice[];
}): FeedbackState {
  const { state, stateWithAction, familyId, occurrence } = args;
  const mergeKey = occurrence.mergeKey;
  return {
    rngState: args.rngState,
    seenActionIds: stateWithAction.seenActionIds,
    lastVariantBySound: {
      ...state.lastVariantBySound,
      [familyId]: args.variantIndex,
    },
    lastPlayedAtBySound: trimBoundedMap(
      state.lastPlayedAtBySound,
      familyId,
      occurrence.atMs
    ),
    lastCollisionAtByKey:
      mergeKey === undefined
        ? state.lastCollisionAtByKey
        : trimBoundedMap(state.lastCollisionAtByKey, mergeKey, occurrence.atMs),
    activeVoices: args.admitted,
  };
}

function playbackRatePatch(
  rate: number | undefined
): { readonly playbackRate: number } | Record<never, never> {
  return rate !== undefined && Number.isFinite(rate) && rate > 0
    ? { playbackRate: rate }
    : {};
}

function buildPlaybackCommand(args: {
  readonly family: SoundFamily<SoundId>;
  readonly bus: SoundBus;
  readonly occurrence: FeedbackOccurrence;
  readonly context: FeedbackContext;
  readonly volume: number;
  readonly variant: { readonly slot: number; readonly url: string };
}): PlaybackCommand {
  const { family, bus, occurrence, context, volume, variant } = args;
  return {
    kind: family.loop ? 'start-ambience' : 'play',
    event: occurrence.event,
    soundId: family.id,
    bus,
    variantSlot: variant.slot,
    ...playbackRatePatch(occurrence.playbackRate),
    url: variant.url,
    volume: Number(volume.toFixed(4)),
    ducked: context.speechActive,
    loop: family.loop,
  };
}

function buildPlayedDecision(args: {
  readonly state: FeedbackState;
  readonly stateWithAction: FeedbackState;
  readonly family: SoundFamily<SoundId>;
  readonly bus: SoundBus;
  readonly occurrence: FeedbackOccurrence;
  readonly context: FeedbackContext;
  readonly volume: number;
}): FeedbackDecision {
  const { state, stateWithAction, family, bus, occurrence, context, volume } =
    args;
  const selection = selectVariantIndex(state, family, occurrence.variantSlot);
  const variant = family.variants[selection.index] ?? family.variants[0];
  const liveVoices = state.activeVoices.filter(
    (v) => v.endsAtMs > occurrence.atMs
  );
  const admitted = admitVoice(
    liveVoices,
    {
      soundId: family.id,
      bus,
      priority: semanticWeightFor(occurrence.event),
      startedAtMs: occurrence.atMs,
      endsAtMs: occurrence.atMs + Math.max(40, variant.durationMs),
    },
    family.maxSimultaneous
  );
  if (admitted === null) {
    return skipDecision(stateWithAction, 'polyphony-cap', family.id);
  }
  const nextState = buildNextFeedbackState({
    state,
    stateWithAction,
    familyId: family.id,
    variantIndex: selection.index,
    rngState: selection.rngState,
    occurrence,
    admitted,
  });
  return {
    nextState,
    commands: [
      buildPlaybackCommand({
        family,
        bus,
        occurrence,
        context,
        volume,
        variant,
      }),
    ],
    outcome: 'play',
    reason: 'played',
    soundId: family.id,
    variantSlot: variant.slot,
  };
}

export function decideFeedback(
  state: FeedbackState,
  occurrence: FeedbackOccurrence,
  context: FeedbackContext
): FeedbackDecision {
  const family = sounds.forEvent(occurrence.event, context.theme);
  if (family === null) return skipDecision(state, 'silent-event');
  const bus = semanticBusFor(occurrence.event);
  const actionId = occurrence.actionId;
  if (
    actionId !== undefined &&
    actionId.length > 0 &&
    state.seenActionIds.includes(actionId)
  ) {
    return skipDecision(state, 'deduped-action', family.id);
  }
  const contextBlocked = checkContextGates(family, bus, occurrence, context);
  if (contextBlocked !== null)
    return skipDecision(state, contextBlocked, family.id);
  const timingBlocked = checkTimingGates(state, family, occurrence);
  if (timingBlocked !== null)
    return skipDecision(state, timingBlocked, family.id);
  const volume = computeEffectiveVolume({
    family,
    bus,
    occurrence,
    context,
    intensity: clampUnitVolume(occurrence.intensity ?? 1),
  });
  if (volume <= 0) {
    return skipDecision(state, 'zero-volume', family.id);
  }
  const stateWithAction: FeedbackState = {
    ...state,
    seenActionIds: recordActionId(state.seenActionIds, actionId),
  };
  return buildPlayedDecision({
    state,
    stateWithAction,
    family,
    bus,
    occurrence,
    context,
    volume,
  });
}
