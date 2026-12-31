import { webPageLifecycle } from '@platform/browser-client/web-page-lifecycle';
import type { Timers } from '@platform/clock-shared/types';

export type FrameScheduler = {
  readonly monotonicNow?: () => number;
  readonly request: (callback: (at: number) => void) => number;
  readonly cancel: (handle: number) => void;
};

export type PresentationVisibility = {
  readonly isVisible: () => boolean;
  readonly subscribe: (onChange: () => void) => () => void;
};

export type LivePosition = {
  readonly position: string | null;
  readonly paused: boolean;
  readonly stale: boolean;
};

export type LivePositionStop = (() => void) & { readonly wake: () => void };

function documentFrames(ownerDocument: Document): FrameScheduler {
  const view = ownerDocument.defaultView;
  if (view === null)
    throw new Error('A live game needs a document shown in a window');
  return {
    request: (callback) => view.requestAnimationFrame(callback),
    cancel: (handle) => view.cancelAnimationFrame(handle),
  };
}

function documentVisibility(): PresentationVisibility {
  const page = webPageLifecycle();
  return {
    isVisible: () => !page.isHidden(),
    subscribe: (onChange) => page.onVisibility(() => onChange()),
  };
}

type LiveOptions = {
  frames?: FrameScheduler | undefined;
  visibility?: PresentationVisibility;
  framed?: (intervalMs: number, workMs: number) => void;
  now?: () => number;
  playing?: (sample: LivePosition) => boolean;
  continuous?: (sample: LivePosition) => boolean;
  timers?: Pick<Timers, 'setTimeout' | 'clearTimeout'>;
  wakeAfterMs?: () => number;
  sample: (at: number) => LivePosition;
  changed: (sample: LivePosition) => void;
  refresh: () => void;
  release: () => void;
};

function present(options: LiveOptions, at: number, previous: number) {
  const start = options.now?.();
  const sample = options.sample(at);
  const playing = options.playing?.(sample) !== false;
  options.changed(sample);
  if (playing && Number.isFinite(previous)) {
    const end = options.now?.();
    const work =
      start === undefined || end === undefined ? Number.NaN : end - start;
    options.framed?.(at - previous, work);
  }
  return {
    continuous: options.continuous?.(sample) ?? playing,
    previous: playing ? at : Number.NaN,
  };
}

function recoveryTimer(options: LiveOptions, wake: () => void) {
  const timers = options.timers;
  let cancel: (() => void) | undefined;
  return {
    cancel: () => cancel?.(),
    arm() {
      const delay = options.wakeAfterMs?.();
      if (!timers || cancel || delay === undefined || !Number.isFinite(delay))
        return;
      const timer = timers.setTimeout(() => {
        cancel = undefined;
        wake();
      }, delay);
      cancel = () => {
        timers.clearTimeout(timer);
        cancel = undefined;
      };
    },
  };
}

export function observeLivePosition(options: LiveOptions): LivePositionStop {
  const frames = options.frames ?? documentFrames(document);
  const visibility = options.visibility ?? documentVisibility();
  let handle: number | null = null;
  let stopped = false;
  let previous = Number.NaN;
  const next = { draw };
  const inactive = () => stopped || handle !== null;
  const recovery = recoveryTimer(options, wake);
  function cancel() {
    recovery.cancel();
    if (handle !== null) frames.cancel(handle);
    handle = null;
  }
  function wake() {
    if (inactive() || !visibility.isVisible()) return;
    recovery.cancel();
    handle = frames.request(next.draw);
  }
  function draw(at: number) {
    handle = null;
    if (stopped || !visibility.isVisible()) return;
    const result = present(options, at, previous);
    previous = result.previous;
    if (inactive()) return;
    if (result.continuous) wake();
    else recovery.arm();
  }
  const change = () => {
    if (stopped) return;
    cancel();
    previous = Number.NaN;
    options.release();
    if (visibility.isVisible()) {
      options.refresh();
      cancel();
      draw(Number.NaN);
    }
  };
  const unsubscribe = visibility.subscribe(change);
  if (visibility.isVisible()) draw(Number.NaN);
  return Object.assign(
    () => {
      stopped = true;
      cancel();
      unsubscribe();
    },
    { wake }
  );
}
