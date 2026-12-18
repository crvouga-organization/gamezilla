import {
  semanticSpecFor,
  semanticTierGain,
} from '@pkgs/sounds-shared-ts/semantic-sound';
import type { UiCue, UiCuePort } from '@pkgs/ui-root-client-ts/theme-context';

export const REPEAT_QUIET_MS = 30;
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
  let pending: UiCue | undefined;
  const settleGesture = (): void => {
    const cue = pending;
    pending = undefined;
    if (cue !== undefined) {
      options.play(cue, { volume: cuePlaybackVolume(cue) });
    }
  };
  return (cue) => {
    const now = options.now();
    const last = lastAt.get(cue);
    if (last !== undefined && now - last < quietMsAfter(cue)) return;
    lastAt.set(cue, now);
    if (pending === undefined) {
      pending = cue;
      void Promise.resolve().then(settleGesture);
    } else if (options.weight(cue) > options.weight(pending)) {
      pending = cue;
    }
  };
}
