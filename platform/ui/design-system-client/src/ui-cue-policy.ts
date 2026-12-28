import {
  semanticSpecFor,
  semanticTierGain,
} from '@platform/sounds-shared/semantic-sound';
import type { UiCue, UiCuePort } from '@platform/ui-client/theme-context';

export const TICK_QUIET_MS = 45;
export const OUTCOME_QUIET_MS = 250;

export type CuePlayback = { readonly volume: number };

export function cuePlaybackVolume(cue: UiCue): number {
  return semanticTierGain(`ui.${cue}`);
}

export function quietMsAfter(cue: UiCue): number {
  return semanticSpecFor(`ui.${cue}`).quietMs;
}

export function createUiCuePort(options: {
  readonly now: () => number;
  readonly play: (cue: UiCue, playback?: CuePlayback) => void;
  readonly weight: (cue: UiCue) => number;
}): UiCuePort {
  const lastAt = new Map<UiCue, number>();
  let pending: { cue: UiCue; at: number } | undefined;
  const settleGesture = (): void => {
    if (pending === undefined) return;
    const { cue, at } = pending;
    pending = undefined;
    lastAt.set(cue, at);
    options.play(cue, { volume: cuePlaybackVolume(cue) });
  };
  return (cue) => {
    const now = options.now();
    const last = lastAt.get(cue);
    if (last !== undefined && now - last < quietMsAfter(cue)) return;
    if (pending === undefined) {
      pending = { cue, at: now };
      void Promise.resolve().then(settleGesture);
    } else if (options.weight(cue) > options.weight(pending.cue)) {
      pending = { cue, at: now };
    }
  };
}
