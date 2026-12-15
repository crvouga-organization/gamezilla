import type { Samples } from './dsp';
import {
  additive,
  filter,
  glide,
  mix,
  noiseBurst,
  SAMPLE_RATE,
  sampleAt,
  warmRoom,
} from './dsp';
import type { KeyVoice, ToneVoice } from './voices';

export type ZapVoice = {
  readonly fromHz: number;
  readonly toHz: number;
  readonly durationMs: number;
  readonly seed: number;
};

export function chime(voice: ToneVoice): Samples {
  const core = additive({
    frequencyHz: voice.frequencyHz,
    partials: [
      { ratio: 1, gain: 1, decayMs: voice.decayMs },
      {
        ratio: 2,
        gain: 0.42 * voice.brightness,
        decayMs: voice.decayMs * 0.72,
      },
      {
        ratio: 3,
        gain: 0.18 * voice.brightness,
        decayMs: voice.decayMs * 0.48,
      },
      { ratio: 4, gain: 0.08 * voice.brightness, decayMs: voice.decayMs * 0.3 },
    ],
    durationMs: voice.durationMs,
    attackMs: 1.5,
  });
  const shimmer = additive({
    frequencyHz: voice.frequencyHz * 1.0035,
    partials: [
      { ratio: 1, gain: 0.45, decayMs: voice.decayMs * 0.92 },
      { ratio: 2, gain: 0.2 * voice.brightness, decayMs: voice.decayMs * 0.6 },
    ],
    durationMs: voice.durationMs,
    attackMs: 2.5,
  });
  return warmRoom(
    mix([
      { samples: core, offsetMs: 0, gain: 1 },
      { samples: shimmer, offsetMs: 0, gain: 0.55 },
    ]),
    0.22
  );
}

export function pluck(voice: ToneVoice, seed: number): Samples {
  const body = additive({
    frequencyHz: voice.frequencyHz,
    partials: [
      { ratio: 1, gain: 1, decayMs: voice.decayMs },
      {
        ratio: 2,
        gain: 0.48 * voice.brightness,
        decayMs: voice.decayMs * 0.65,
      },
      { ratio: 3, gain: 0.24 * voice.brightness, decayMs: voice.decayMs * 0.4 },
      {
        ratio: 4,
        gain: 0.12 * voice.brightness,
        decayMs: voice.decayMs * 0.22,
      },
      {
        ratio: 5,
        gain: 0.05 * voice.brightness,
        decayMs: voice.decayMs * 0.14,
      },
    ],
    durationMs: voice.durationMs,
    attackMs: 0.7,
  });
  const finger = filter(
    noiseBurst({ durationMs: 14, decayMs: 2.2, seed }),
    'bandpass',
    Math.min(4800, voice.frequencyHz * 3.5),
    1.5
  );
  return mix([
    { samples: body, offsetMs: 0, gain: 1 },
    { samples: finger, offsetMs: 0, gain: 0.2 * voice.brightness },
  ]);
}

export function brass(voice: ToneVoice): Samples {
  const raw = additive({
    frequencyHz: voice.frequencyHz,
    partials: [
      { ratio: 1, gain: 1, decayMs: voice.decayMs },
      {
        ratio: 2,
        gain: 0.62 * voice.brightness,
        decayMs: voice.decayMs * 0.88,
      },
      {
        ratio: 3,
        gain: 0.36 * voice.brightness,
        decayMs: voice.decayMs * 0.76,
      },
      { ratio: 4, gain: 0.18 * voice.brightness, decayMs: voice.decayMs * 0.6 },
      {
        ratio: 5,
        gain: 0.09 * voice.brightness,
        decayMs: voice.decayMs * 0.44,
      },
    ],
    durationMs: voice.durationMs,
    attackMs: 24,
  });
  return warmRoom(filter(raw, 'lowpass', 2400 + 1600 * voice.brightness), 0.2);
}

export function wood(voice: KeyVoice): Samples {
  const knock = glide({
    fromHz: voice.bodyHz * 2.4,
    toHz: voice.bodyHz,
    glideMs: 8,
    durationMs: voice.durationMs,
    decayMs: voice.durationMs / 4.2,
    attackMs: 0.3,
  });
  const cavity = additive({
    frequencyHz: voice.bodyHz * 1.48,
    partials: [
      { ratio: 1, gain: 0.65, decayMs: voice.durationMs / 4.8 },
      { ratio: 2.7, gain: 0.25, decayMs: voice.durationMs / 8 },
    ],
    durationMs: voice.durationMs,
    attackMs: 0.4,
  });
  const snap = filter(
    noiseBurst({ durationMs: 12, decayMs: 1.5, seed: voice.seed }),
    'bandpass',
    1900,
    1.3
  );
  return mix([
    { samples: knock, offsetMs: 0, gain: 0.9 },
    { samples: cavity, offsetMs: 0, gain: 0.6 },
    { samples: snap, offsetMs: 0, gain: 0.42 },
  ]);
}

export function zap(voice: ZapVoice): Samples {
  const sweep = glide({
    fromHz: voice.fromHz,
    toHz: voice.toHz,
    glideMs: voice.durationMs * 0.75,
    durationMs: voice.durationMs,
    decayMs: voice.durationMs * 0.42,
    attackMs: 1.2,
  });
  const harmonic = new Float32Array(sweep.length);
  for (let index = 0; index < sweep.length; index += 1) {
    const value = sampleAt(sweep, index);
    const t = index / SAMPLE_RATE;
    harmonic[index] =
      Math.tanh(value * 2.2) * 0.72 * Math.exp(-t / (voice.durationMs / 1600));
  }
  const edge = filter(
    noiseBurst({
      durationMs: Math.min(45, voice.durationMs),
      decayMs: 8,
      seed: voice.seed,
    }),
    'bandpass',
    Math.min(5000, Math.max(800, voice.fromHz * 2)),
    1.5
  );
  return mix([
    { samples: harmonic, offsetMs: 0, gain: 1 },
    { samples: edge, offsetMs: 0, gain: 0.22 },
  ]);
}
