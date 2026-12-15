export const SONIC_LAYER_NAMES = [
  'touch',
  'control',
  'play',
  'feedback',
  'message',
  'reward',
  'music',
] as const;

export type SonicLayer = (typeof SONIC_LAYER_NAMES)[number];

export type SonicLayerSpec = {
  readonly maxDurationMs: number;
  readonly loudnessDecibels: number;
};

export const SONIC_LAYERS: Readonly<Record<SonicLayer, SonicLayerSpec>> = {
  touch: { maxDurationMs: 180, loudnessDecibels: -25 },
  control: { maxDurationMs: 380, loudnessDecibels: -23 },
  play: { maxDurationMs: 950, loudnessDecibels: -19 },
  feedback: { maxDurationMs: 900, loudnessDecibels: -16 },
  message: { maxDurationMs: 1500, loudnessDecibels: -15 },
  reward: { maxDurationMs: 2800, loudnessDecibels: -13 },
  music: { maxDurationMs: 18000, loudnessDecibels: -28 },
};

export const SONIC_SPEECH = {
  loudnessDecibels: -22,
  sourceLoudnessDecibels: -15,
  peakCeilingDecibels: -3,
  playbackGain: 0.45,
} as const;

export function isSonicLayer(value: string): value is SonicLayer {
  return SONIC_LAYER_NAMES.some((name) => name === value);
}

export const SONIC_MASTER = {
  peakCeilingDecibels: -1,
  loudnessToleranceDecibels: 1.5,
  fadeOutMs: 8,
  tailFloorDecibels: -50,
  encoderPaddingMs: 14,
  sampleRateHz: 44100,
} as const;

export const SONIC_KEY = {
  root: 'D',
  scale: 'major-pentatonic',
  notes: ['D', 'E', 'F#', 'A', 'B'],
} as const;
