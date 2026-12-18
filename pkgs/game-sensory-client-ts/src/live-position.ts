export type FrameScheduler = {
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
  const ownerDocument = document;
  return {
    isVisible: () => ownerDocument.visibilityState !== 'hidden',
    subscribe: (onChange) => {
      ownerDocument.addEventListener('visibilitychange', onChange);
      return () => {
        ownerDocument.removeEventListener('visibilitychange', onChange);
      };
    },
  };
}

export function observeLivePosition(options: {
  frames?: FrameScheduler | undefined;
  visibility?: PresentationVisibility;
  framed?: (intervalMs: number) => void;
  playing?: (sample: LivePosition) => boolean;
  sample: () => LivePosition;
  changed: (sample: LivePosition) => void;
  refresh: () => void;
  release: () => void;
}): () => void {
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
    if (!Number.isNaN(previous)) options.framed?.(at - previous);
    const sample = options.sample();
    previous = options.playing?.(sample) === false ? Number.NaN : at;
    options.changed(sample);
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
