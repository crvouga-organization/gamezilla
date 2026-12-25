import { webPageLifecycle } from '@platform/browser-client/web-page-lifecycle';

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
  sample: () => LivePosition;
  changed: (sample: LivePosition) => void;
  refresh: () => void;
  release: () => void;
};

function present(options: LiveOptions, at: number, previous: number) {
  const start = options.now?.();
  const sample = options.sample();
  const playing = options.playing?.(sample) !== false;
  options.changed(sample);
  if (playing && Number.isFinite(previous)) {
    const end = options.now?.();
    const work =
      start === undefined || end === undefined ? Number.NaN : end - start;
    options.framed?.(at - previous, work);
  }
  return playing ? at : Number.NaN;
}

export function observeLivePosition(options: LiveOptions): () => void {
  const frames = options.frames ?? documentFrames(document);
  let handle: number | null = null;
  let stopped = false;
  let previous = Number.NaN;
  const visibility = options.visibility ?? documentVisibility();
  const visible = visibility.isVisible;
  const nextFrame: { callback: (at: number) => void } = {
    callback: () => undefined,
  };
  const cancel = () => {
    if (handle !== null) frames.cancel(handle);
    handle = null;
  };
  const scheduleFrame = () => {
    if (!stopped) handle = frames.request(nextFrame.callback);
  };
  const frame = (at: number) => {
    handle = null;
    if (stopped || !visible()) return;
    previous = present(options, at, previous);
    scheduleFrame();
  };
  nextFrame.callback = frame;
  const change = () => {
    if (stopped) return;
    cancel();
    previous = Number.NaN;
    options.release();
    if (visible()) {
      options.refresh();
      options.changed(options.sample());
      scheduleFrame();
    }
  };
  const unsubscribeVisibility = visibility.subscribe(change);
  if (visible()) {
    options.changed(options.sample());
    scheduleFrame();
  }
  return () => {
    stopped = true;
    cancel();
    unsubscribeVisibility();
  };
}
