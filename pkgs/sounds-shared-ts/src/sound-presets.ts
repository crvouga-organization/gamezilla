import type {
  GameAmbienceTheme,
  GameCue,
} from '@pkgs/turn-game-shared-ts/game-cue';
import { SONIC_LAYERS, SONIC_MASTER, type SonicLayer } from './sonic-identity';
import type { UiCue } from './ui-cues';

export type FeedbackEventId =
  | `ui.${UiCue}`
  | `game.${GameCue}`
  | `ambience.${GameAmbienceTheme}`;

export const SOUND_THEME_IDS = ['dark', 'light'] as const;

export type SoundThemeId = (typeof SOUND_THEME_IDS)[number];

export type SoundBus = 'interface' | 'effects' | 'ambience';

export type SoundRepeatPolicy =
  | 'no-immediate-repeat'
  | 'round-robin'
  | 'single';

export const SOUND_PRESET_NAMES = [
  'contact',
  'control',
  'feedback',
  'message',
  'reward',
  'ambience',
] as const;

export type SoundPresetName = (typeof SOUND_PRESET_NAMES)[number];

export type SoundEditRecipe = {
  readonly trimThresholdDb: number;
  readonly fadeInMs: number;
  readonly fadeOutMs: number;
  readonly maxDurationMs: number;
  readonly targetLoudnessDb: number;
  readonly peakCeilingDb: number;
  readonly sampleRateHz: number;
  readonly mono: boolean;
  readonly loop: boolean;
};

export type SoundPreset = {
  readonly bus: SoundBus;
  readonly layer: SonicLayer;
  readonly gain: number;
  readonly maxSimultaneous: number;
  readonly cooldownMs: number;
  readonly repeatPolicy: SoundRepeatPolicy;
  readonly edit: SoundEditRecipe;
};

export const SOUND_PRESETS: Readonly<Record<SoundPresetName, SoundPreset>> = {
  contact: {
    bus: 'effects',
    layer: 'play',
    gain: 1,
    maxSimultaneous: 3,
    cooldownMs: 40,
    repeatPolicy: 'no-immediate-repeat',
    edit: {
      trimThresholdDb: -48,
      fadeInMs: 2,
      fadeOutMs: 12,
      maxDurationMs: SONIC_LAYERS.play.maxDurationMs,
      targetLoudnessDb: SONIC_LAYERS.play.loudnessDecibels,
      peakCeilingDb: SONIC_MASTER.peakCeilingDecibels,
      sampleRateHz: SONIC_MASTER.sampleRateHz,
      mono: true,
      loop: false,
    },
  },
  control: {
    bus: 'interface',
    layer: 'control',
    gain: 1,
    maxSimultaneous: 2,
    cooldownMs: 30,
    repeatPolicy: 'no-immediate-repeat',
    edit: {
      trimThresholdDb: -50,
      fadeInMs: 2,
      fadeOutMs: 10,
      maxDurationMs: SONIC_LAYERS.control.maxDurationMs,
      targetLoudnessDb: SONIC_LAYERS.control.loudnessDecibels,
      peakCeilingDb: SONIC_MASTER.peakCeilingDecibels,
      sampleRateHz: SONIC_MASTER.sampleRateHz,
      mono: true,
      loop: false,
    },
  },
  feedback: {
    bus: 'effects',
    layer: 'feedback',
    gain: 1,
    maxSimultaneous: 2,
    cooldownMs: 120,
    repeatPolicy: 'no-immediate-repeat',
    edit: {
      trimThresholdDb: -50,
      fadeInMs: 3,
      fadeOutMs: 16,
      maxDurationMs: SONIC_LAYERS.feedback.maxDurationMs,
      targetLoudnessDb: SONIC_LAYERS.feedback.loudnessDecibels,
      peakCeilingDb: SONIC_MASTER.peakCeilingDecibels,
      sampleRateHz: SONIC_MASTER.sampleRateHz,
      mono: true,
      loop: false,
    },
  },
  message: {
    bus: 'effects',
    layer: 'message',
    gain: 1,
    maxSimultaneous: 2,
    cooldownMs: 180,
    repeatPolicy: 'no-immediate-repeat',
    edit: {
      trimThresholdDb: -50,
      fadeInMs: 4,
      fadeOutMs: 20,
      maxDurationMs: SONIC_LAYERS.message.maxDurationMs,
      targetLoudnessDb: SONIC_LAYERS.message.loudnessDecibels,
      peakCeilingDb: SONIC_MASTER.peakCeilingDecibels,
      sampleRateHz: SONIC_MASTER.sampleRateHz,
      mono: true,
      loop: false,
    },
  },
  reward: {
    bus: 'effects',
    layer: 'reward',
    gain: 1,
    maxSimultaneous: 1,
    cooldownMs: 250,
    repeatPolicy: 'no-immediate-repeat',
    edit: {
      trimThresholdDb: -52,
      fadeInMs: 4,
      fadeOutMs: 28,
      maxDurationMs: SONIC_LAYERS.reward.maxDurationMs,
      targetLoudnessDb: SONIC_LAYERS.reward.loudnessDecibels,
      peakCeilingDb: SONIC_MASTER.peakCeilingDecibels,
      sampleRateHz: SONIC_MASTER.sampleRateHz,
      mono: true,
      loop: false,
    },
  },
  ambience: {
    bus: 'ambience',
    layer: 'music',
    gain: 1,
    maxSimultaneous: 1,
    cooldownMs: 0,
    repeatPolicy: 'single',
    edit: {
      trimThresholdDb: -60,
      fadeInMs: 40,
      fadeOutMs: 40,
      maxDurationMs: SONIC_LAYERS.music.maxDurationMs,
      targetLoudnessDb: SONIC_LAYERS.music.loudnessDecibels,
      peakCeilingDb: SONIC_MASTER.peakCeilingDecibels,
      sampleRateHz: SONIC_MASTER.sampleRateHz,
      mono: true,
      loop: true,
    },
  },
};

export type SoundVariantRef = {
  readonly slot: number;
  readonly url: string;
  readonly durationMs: number;
};

export type SoundFamily<Id extends string = string> = {
  readonly id: Id;
  readonly preset: SoundPresetName;
  readonly bus: SoundBus;
  readonly layer: SonicLayer;
  readonly gain: number;
  readonly cooldownMs: number;
  readonly maxSimultaneous: number;
  readonly repeatPolicy: SoundRepeatPolicy;
  readonly loop: boolean;
  readonly variants: readonly [SoundVariantRef, ...SoundVariantRef[]];
};

export type SoundFamilySpec = readonly [
  preset: SoundPresetName,
  gain: number,
  start: number,
  firstDuration: number,
  ...restDurations: number[],
];

function isFamilyMap<Specs extends Readonly<Record<string, SoundFamilySpec>>>(
  map: Readonly<Record<string, SoundFamily>>,
  specs: Specs
): map is { readonly [Id in keyof Specs & string]: SoundFamily<Id> } {
  return Object.keys(specs).every((id) => Object.hasOwn(map, id));
}

export function buildSoundFamilies<
  Specs extends Readonly<Record<string, SoundFamilySpec>>,
>(
  urls: readonly string[],
  specs: Specs
): { readonly [Id in keyof Specs & string]: SoundFamily<Id> } {
  const built: Record<string, SoundFamily> = {};
  for (const [id, spec] of Object.entries(specs)) {
    const [preset, gain, start, firstDuration, ...restDurations] = spec;
    const presetDef = SOUND_PRESETS[preset];
    const firstVariant: SoundVariantRef = {
      slot: 1,
      url: urls[start] ?? '',
      durationMs: firstDuration,
    };
    const restVariants = restDurations.map(
      (durationMs, offset): SoundVariantRef => ({
        slot: offset + 2,
        url: urls[start + offset + 1] ?? '',
        durationMs,
      })
    );
    built[id] = {
      id,
      preset,
      bus: presetDef.bus,
      layer: presetDef.layer,
      gain,
      cooldownMs: presetDef.cooldownMs,
      maxSimultaneous: presetDef.maxSimultaneous,
      repeatPolicy: presetDef.repeatPolicy,
      loop: presetDef.edit.loop,
      variants: [firstVariant, ...restVariants],
    };
  }
  if (!isFamilyMap(built, specs)) {
    throw new Error('buildSoundFamilies: missing built sound family');
  }
  return built;
}

const PRESET_SET: ReadonlySet<string> = new Set(SOUND_PRESET_NAMES);

export function isSoundPresetName(value: unknown): value is SoundPresetName {
  return typeof value === 'string' && PRESET_SET.has(value);
}

export function presetRecipeKey(presetName: SoundPresetName): string {
  const edit = SOUND_PRESETS[presetName].edit;
  return [
    'v1',
    presetName,
    `trim=${String(edit.trimThresholdDb)}`,
    `fi=${String(edit.fadeInMs)}`,
    `fo=${String(edit.fadeOutMs)}`,
    `max=${String(edit.maxDurationMs)}`,
    `rms=${String(edit.targetLoudnessDb)}`,
    `tp=${String(edit.peakCeilingDb)}`,
    `sr=${String(edit.sampleRateHz)}`,
    `mono=${edit.mono ? '1' : '0'}`,
    `loop=${edit.loop ? '1' : '0'}`,
  ].join(':');
}
