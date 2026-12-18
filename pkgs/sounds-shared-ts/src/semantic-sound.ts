import {
  SEMANTIC_EVENT_CODES,
  SEMANTIC_EVENT_IDS,
  type SemanticSoundCategory,
  type SemanticSoundTier,
} from './feedback-taxonomy';
import { SONIC_LAYERS } from './sonic-identity';
import type { SoundBus, SoundThemeId } from './sound-presets';
import { type FeedbackEventId, type SoundId, sounds } from './sounds.generated';
import {
  clampUnitVolume,
  linearGainToDecibels,
  perceptualVolumeGain,
} from './volume-curve';

export type { SemanticSoundCategory, SemanticSoundTier };
export { SEMANTIC_EVENT_IDS };

export const SEMANTIC_SOUND_TIERS: readonly SemanticSoundTier[] = [
  'silent',
  'whisper',
  'tactile',
  'action',
  'outcome',
  'attention',
  'celebration',
];

export type SemanticTierSpec = {
  readonly tier: SemanticSoundTier;
  readonly rank: number;
  readonly label: string;
  readonly summary: string;
  readonly gain: number;
  readonly relativeDb: number;
  readonly defaultQuietMs: number;
};

export const SEMANTIC_TIER_SPECS: Readonly<
  Record<SemanticSoundTier, SemanticTierSpec>
> = {
  silent: {
    tier: 'silent',
    rank: 0,
    label: 'Silent',
    summary:
      'Intentional silence for high-frequency chrome, structural overlays, and ambient ticks.',
    gain: 0,
    relativeDb: -120,
    defaultQuietMs: 0,
  },
  whisper: {
    tier: 'whisper',
    rank: 1,
    label: 'Whisper',
    summary:
      'Barely-there symmetric navigation and micro-detent feedback well below primary clicks.',
    gain: 0.26,
    relativeDb: -11.7,
    defaultQuietMs: 35,
  },
  tactile: {
    tier: 'tactile',
    rank: 2,
    label: 'Tactile',
    summary:
      'Quiet mechanical feedback for routine controls, picks, directional toggles, and slider settle.',
    gain: 0.42,
    relativeDb: -7.5,
    defaultQuietMs: 30,
  },
  action: {
    tier: 'action',
    rank: 3,
    label: 'Action',
    summary:
      'Deliberate physical clicks for primary, destructive, retry, and explicit confirmation buttons.',
    gain: 0.58,
    relativeDb: -4.7,
    defaultQuietMs: 30,
  },
  outcome: {
    tier: 'outcome',
    rank: 4,
    label: 'Outcome',
    summary:
      'Clear completion cues for state mutations, destructive finishes, reconnects, and routine tabletop play.',
    gain: 0.74,
    relativeDb: -2.6,
    defaultQuietMs: 140,
  },
  attention: {
    tier: 'attention',
    rank: 5,
    label: 'Attention',
    summary:
      'Warm non-startling cues for warnings, refusals, errors, connection loss, presence, and turning points.',
    gain: 0.86,
    relativeDb: -1.3,
    defaultQuietMs: 220,
  },
  celebration: {
    tier: 'celebration',
    rank: 6,
    label: 'Celebration',
    summary:
      'Full dynamic ceiling reserved exclusively for earned achievements, solved puzzles, and match conclusions.',
    gain: 1,
    relativeDb: 0,
    defaultQuietMs: 250,
  },
};

export type SemanticSoundDomain = 'ui' | 'game' | 'ambience';

export type SemanticEventSpec = {
  readonly event: FeedbackEventId;
  readonly domain: SemanticSoundDomain;
  readonly bus: SoundBus;
  readonly tier: SemanticSoundTier;
  readonly category: SemanticSoundCategory;
  readonly label: string;
  readonly meaning: string;
  readonly quietMs: number;
};

const TIER_SET: Readonly<Record<string, SemanticSoundTier>> = {
  silent: 'silent',
  whisper: 'whisper',
  tactile: 'tactile',
  action: 'action',
  outcome: 'outcome',
  attention: 'attention',
  celebration: 'celebration',
};

const CATEGORY_SET: Readonly<Record<string, SemanticSoundCategory>> = {
  chrome: 'chrome',
  navigation: 'navigation',
  control: 'control',
  selection: 'selection',
  toggle: 'toggle',
  slider: 'slider',
  action: 'action',
  mutation: 'mutation',
  destructive: 'destructive',
  validation: 'validation',
  connectivity: 'connectivity',
  presence: 'presence',
  social: 'social',
  tabletop: 'tabletop',
  cards: 'cards',
  naval: 'naval',
  arcade: 'arcade',
  puzzle: 'puzzle',
  match: 'match',
  ambience: 'ambience',
};

function domainForEvent(event: FeedbackEventId): SemanticSoundDomain {
  if (event.startsWith('ui.')) return 'ui';
  if (event.startsWith('ambience.')) return 'ambience';
  return 'game';
}

function busForDomain(domain: SemanticSoundDomain): SoundBus {
  if (domain === 'ui') return 'interface';
  if (domain === 'ambience') return 'ambience';
  return 'effects';
}

function parseTier(event: FeedbackEventId): SemanticSoundTier {
  const token = SEMANTIC_EVENT_CODES[event].split('|')[0] ?? 'silent';
  return TIER_SET[token] ?? 'silent';
}

export function semanticSpecFor(event: FeedbackEventId): SemanticEventSpec {
  const [rawTier, rawCategory, label, meaning, rawQuiet] =
    SEMANTIC_EVENT_CODES[event].split('|');
  const tier = TIER_SET[rawTier ?? ''] ?? 'silent';
  const category = CATEGORY_SET[rawCategory ?? ''] ?? 'chrome';
  const domain = domainForEvent(event);
  const parsedQuiet = rawQuiet === undefined ? Number.NaN : Number(rawQuiet);
  return {
    event,
    domain,
    bus: busForDomain(domain),
    tier,
    category,
    label: label ?? event,
    meaning: meaning ?? '',
    quietMs: Number.isFinite(parsedQuiet)
      ? parsedQuiet
      : SEMANTIC_TIER_SPECS[tier].defaultQuietMs,
  };
}

export function semanticTierGain(event: FeedbackEventId): number {
  return SEMANTIC_TIER_SPECS[parseTier(event)].gain;
}

export function semanticBusFor(event: FeedbackEventId): SoundBus {
  return busForDomain(domainForEvent(event));
}

export function semanticWeightFor(event: FeedbackEventId): number {
  return SEMANTIC_TIER_SPECS[parseTier(event)].rank;
}

export const SPEECH_DUCK_FACTOR: Readonly<Record<SoundBus, number>> = {
  interface: 0.5,
  effects: 0.35,
  ambience: 0.25,
};

export function computeSemanticEffectiveVolume(args: {
  readonly event: FeedbackEventId;
  readonly familyGain: number;
  readonly masterVolume: number;
  readonly busVolume: number;
  readonly speechActive: boolean;
  readonly intensity?: number | undefined;
  readonly multiplier?: number | undefined;
}): number {
  const spec = semanticSpecFor(args.event);
  const tierGain = SEMANTIC_TIER_SPECS[spec.tier].gain;
  if (tierGain <= 0) return 0;
  const masterGain = perceptualVolumeGain(args.masterVolume);
  const busGain = perceptualVolumeGain(args.busVolume);
  if (masterGain <= 0 || busGain <= 0) return 0;
  const duckFactor = args.speechActive ? SPEECH_DUCK_FACTOR[spec.bus] : 1;
  const intensityScale = 0.5 + 0.5 * clampUnitVolume(args.intensity ?? 1);
  const multiplier = clampUnitVolume(args.multiplier ?? 1);
  return clampUnitVolume(
    args.familyGain *
      tierGain *
      masterGain *
      busGain *
      duckFactor *
      intensityScale *
      multiplier
  );
}

export type SemanticEventAcoustics = {
  readonly spec: SemanticEventSpec;
  readonly soundId: SoundId | null;
  readonly tierGain: number;
  readonly familyGain: number;
  readonly effectiveGain: number;
  readonly presetLoudnessDb: number | null;
  readonly effectiveRmsDb: number | null;
};

export function inspectSemanticEvent(
  event: FeedbackEventId,
  theme?: SoundThemeId
): SemanticEventAcoustics {
  const spec = semanticSpecFor(event);
  const family = sounds.forEvent(event, theme);
  const tierGain = SEMANTIC_TIER_SPECS[spec.tier].gain;
  if (family === null || tierGain <= 0) {
    return {
      spec,
      soundId: null,
      tierGain,
      familyGain: 0,
      effectiveGain: 0,
      presetLoudnessDb: null,
      effectiveRmsDb: null,
    };
  }
  const effectiveGain = clampUnitVolume(family.gain * tierGain);
  const presetLoudnessDb = SONIC_LAYERS[family.layer].loudnessDecibels;
  const effectiveRmsDb =
    Math.round((presetLoudnessDb + linearGainToDecibels(effectiveGain)) * 10) /
    10;
  return {
    spec,
    soundId: family.id,
    tierGain,
    familyGain: family.gain,
    effectiveGain,
    presetLoudnessDb,
    effectiveRmsDb,
  };
}
