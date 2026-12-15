import type { Part, Placement } from './kit';

type HarmonicOptions = {
  readonly startMs?: number;
  readonly gain?: number;
  readonly brightness?: number;
};

export function chimes(
  notes: readonly string[],
  stepMs: number,
  decayMs: number,
  options: HarmonicOptions = {}
): readonly Part[] {
  return notes.map((note, index) => ({
    atMs: (options.startMs ?? 0) + index * stepMs,
    gain: options.gain ?? 1,
    voice: {
      kind: 'chime',
      note,
      decayMs,
      durationMs: Math.round(decayMs * 2.8),
      brightness: options.brightness ?? 0.85,
    },
  }));
}

export function plucks(
  notes: readonly string[],
  stepMs: number,
  decayMs: number,
  options: HarmonicOptions = {}
): readonly Part[] {
  return notes.map((note, index) => ({
    atMs: (options.startMs ?? 0) + index * stepMs,
    gain: options.gain ?? 1,
    voice: {
      kind: 'pluck',
      note,
      decayMs,
      durationMs: Math.round(decayMs * 2.8),
      brightness: options.brightness ?? 0.85,
    },
  }));
}

export function brasses(
  notes: readonly string[],
  stepMs: number,
  decayMs: number,
  options: HarmonicOptions = {}
): readonly Part[] {
  return notes.map((note, index) => ({
    atMs: (options.startMs ?? 0) + index * stepMs,
    gain: options.gain ?? 1,
    voice: {
      kind: 'brass',
      note,
      decayMs,
      durationMs: Math.round(decayMs * 2.6),
      brightness: options.brightness ?? 0.72,
    },
  }));
}

export function woodKnock(
  bodyHz: number,
  durationMs: number,
  atMs = 0,
  gain = 1
): Part {
  return { atMs, gain, voice: { kind: 'wood', bodyHz, durationMs } };
}

export function neonZap(
  fromHz: number,
  toHz: number,
  durationMs: number,
  placement: Placement = {}
): Part {
  return {
    atMs: placement.atMs ?? 0,
    gain: placement.gain ?? 1,
    voice: { kind: 'zap', fromHz, toHz, durationMs },
  };
}
