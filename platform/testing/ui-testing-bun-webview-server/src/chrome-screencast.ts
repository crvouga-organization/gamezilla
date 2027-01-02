export type ScreencastFrame = {
  readonly timestamp: number;
  readonly jpeg: string;
};

export type ScreencastStartOptions = {
  readonly quality?: number;
  readonly maxWidth?: number;
  readonly maxHeight?: number;
  readonly everyNthFrame?: number;
  readonly maxBytes?: number;
  readonly dropOldest?: boolean;
  readonly allowEmpty?: boolean;
};

export type Screencast = {
  start(options?: ScreencastStartOptions): Promise<void>;
  stop(): Promise<readonly ScreencastFrame[]>;
};

export type CdpCommands = {
  cdp(method: string, params?: Record<string, unknown>): Promise<unknown>;
};

export function createCdpQueue() {
  let pending: Promise<unknown> = Promise.resolve();
  return <T>(run: () => Promise<T>): Promise<T> => {
    const result = pending.then(run);
    pending = result.catch(() => undefined);
    return result;
  };
}

type FrameEvent = {
  readonly sessionId: number;
  readonly metadata: { readonly timestamp: number };
  readonly data: string;
};

const MAX_RECORDING_BYTES = 16 * 1024 * 1024;

function parseFrameEvent(data: unknown): FrameEvent | undefined {
  if (typeof data !== 'object' || data === null) return undefined;
  const sessionId: unknown = Reflect.get(data, 'sessionId');
  const metadata: unknown = Reflect.get(data, 'metadata');
  const jpeg: unknown = Reflect.get(data, 'data');
  const timestamp: unknown =
    typeof metadata === 'object' && metadata !== null
      ? Reflect.get(metadata, 'timestamp')
      : undefined;
  if (
    typeof sessionId !== 'number' ||
    typeof timestamp !== 'number' ||
    typeof jpeg !== 'string'
  )
    return undefined;
  return { sessionId, metadata: { timestamp }, data: jpeg };
}

function serializeCommands(view: CdpCommands): CdpCommands['cdp'] {
  const enqueue = createCdpQueue();
  return (method, params) => enqueue(() => view.cdp(method, params));
}

function dropOldestToFit(
  frames: ScreencastFrame[],
  currentBytes: number,
  incomingBytes: number,
  maxBytes: number
): number {
  let bytes = currentBytes;
  const maxDrops = frames.length;
  for (
    let step = 0;
    step < maxDrops && bytes + incomingBytes > maxBytes;
    step += 1
  ) {
    const dropped = frames.shift();
    if (dropped !== undefined) bytes -= dropped.jpeg.length;
  }
  return bytes;
}

function createRecording(cdp: CdpCommands['cdp']) {
  let frames: ScreencastFrame[] = [];
  let bytes = 0;
  let error: Error | null = null;
  let maxBytes = MAX_RECORDING_BYTES;
  let dropOldest = false;
  let allowEmpty = false;

  const acknowledge = (sessionId: number): void => {
    void cdp('Page.screencastFrameAck', { sessionId }).catch(
      (cause: unknown) => {
        error ??= new Error('Chrome did not acknowledge the captured frame', {
          cause,
        });
      }
    );
  };

  const keep = (frame: FrameEvent): void => {
    const frameBytes = frame.data.length;
    if (dropOldest) {
      bytes = dropOldestToFit(frames, bytes, frameBytes, maxBytes);
      if (bytes + frameBytes > maxBytes) return;
    } else if (bytes + frameBytes > maxBytes) {
      error ??= new Error('Browser recording exceeded 16 MiB');
    }
    if (error === null) {
      bytes += frameBytes;
      frames.push({ timestamp: frame.metadata.timestamp, jpeg: frame.data });
    }
  };

  return {
    reset(options?: ScreencastStartOptions): void {
      frames = [];
      bytes = 0;
      error = null;
      maxBytes = options?.maxBytes ?? MAX_RECORDING_BYTES;
      dropOldest = options?.dropOldest === true;
      allowEmpty = options?.allowEmpty === true;
    },
    receive(data: unknown): void {
      const frame = parseFrameEvent(data);
      if (frame === undefined) {
        error ??= new Error('Chrome sent an unreadable browser frame');
        return;
      }
      keep(frame);
      acknowledge(frame.sessionId);
    },
    finish(): readonly ScreencastFrame[] {
      if (error !== null) throw error;
      if (!frames.length && !allowEmpty)
        throw new Error('Chrome captured no browser frames');
      return frames;
    },
    discard(): void {
      frames = [];
      bytes = 0;
    },
  };
}

export function chromeScreencast(
  view: EventTarget & CdpCommands
): Screencast & CdpCommands {
  const cdp = serializeCommands(view);
  const recording = createRecording(cdp);
  let subscription: AbortController | undefined;
  return {
    cdp,
    async start(options) {
      recording.reset(options);
      subscription = new AbortController();
      view.addEventListener(
        'Page.screencastFrame',
        (event) => {
          if (event instanceof MessageEvent) recording.receive(event.data);
        },
        { signal: subscription.signal }
      );
      try {
        await cdp('Page.startScreencast', {
          format: 'jpeg',
          quality: options?.quality ?? 90,
          everyNthFrame: options?.everyNthFrame ?? 1,
          ...(options?.maxWidth === undefined
            ? {}
            : { maxWidth: options.maxWidth }),
          ...(options?.maxHeight === undefined
            ? {}
            : { maxHeight: options.maxHeight }),
        });
      } catch (cause) {
        subscription?.abort();
        throw cause;
      }
    },
    async stop() {
      try {
        await cdp('Page.stopScreencast');
        return recording.finish();
      } finally {
        subscription?.abort();
        recording.discard();
      }
    },
  };
}
