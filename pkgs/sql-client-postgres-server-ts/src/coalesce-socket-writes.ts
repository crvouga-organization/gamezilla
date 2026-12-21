type WriteCallback = (error?: Error | null) => void;

export type CoalescedWriteStream = {
  write(
    data: Uint8Array | string,
    encoding?: BufferEncoding | WriteCallback,
    callback?: WriteCallback
  ): boolean;
  end?(cb?: () => void): unknown;
  cork?: () => void;
  uncork?: () => void;
};

type PendingWrite = {
  readonly data: Uint8Array;
  readonly callback?: WriteCallback;
};

type WriteArgs = {
  readonly encoding?: BufferEncoding;
  readonly callback?: WriteCallback;
};

function bytesOf(
  data: Uint8Array | string,
  encoding: BufferEncoding | undefined
): Uint8Array {
  return typeof data === 'string'
    ? Buffer.from(data, encoding ?? 'utf8')
    : data;
}

function writeArgs(
  encodingOrCallback: BufferEncoding | WriteCallback | undefined,
  callback: WriteCallback | undefined
): WriteArgs {
  if (typeof encodingOrCallback === 'function') {
    return callback === undefined
      ? { callback: encodingOrCallback }
      : { callback };
  }
  if (encodingOrCallback === undefined && callback === undefined) return {};
  if (encodingOrCallback === undefined) {
    if (callback === undefined) return {};
    return { callback };
  }
  if (callback === undefined) return { encoding: encodingOrCallback };
  return { encoding: encodingOrCallback, callback };
}

function writeBatch(
  stream: CoalescedWriteStream,
  write: CoalescedWriteStream['write'],
  batch: readonly PendingWrite[]
): void {
  const chunks: Uint8Array[] = [];
  const callbacks: WriteCallback[] = [];
  for (const entry of batch) {
    chunks.push(entry.data);
    if (entry.callback !== undefined) callbacks.push(entry.callback);
  }
  const combined = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks);
  if (combined === undefined) return;
  if (callbacks.length === 0) {
    write.call(stream, combined);
    return;
  }
  write.call(stream, combined, (error?: Error | null) => {
    for (const notify of callbacks) notify(error);
  });
}

export function coalesceSocketWrites(stream: CoalescedWriteStream): void {
  if (
    typeof stream.cork === 'function' &&
    typeof stream.uncork === 'function'
  ) {
    return;
  }
  const write = stream.write;
  const end = stream.end;
  let depth = 0;
  let pending: PendingWrite[] = [];
  let flushScheduled = false;

  const flushNow = (): void => {
    const batch = pending;
    pending = [];
    if (batch.length === 0) return;
    writeBatch(stream, write, batch);
  };

  const scheduleFlush = (): void => {
    if (flushScheduled || depth > 0 || pending.length === 0) return;
    flushScheduled = true;
    queueMicrotask(() => {
      flushScheduled = false;
      if (depth === 0) flushNow();
    });
  };

  stream.cork = () => {
    depth += 1;
  };
  stream.uncork = () => {
    if (depth === 0) return;
    depth -= 1;
    if (depth === 0) scheduleFlush();
  };
  stream.write = (data, encodingOrCallback, callback) => {
    const parsed = writeArgs(encodingOrCallback, callback);
    const dataBytes = bytesOf(data, parsed.encoding);
    pending.push(
      parsed.callback === undefined
        ? { data: dataBytes }
        : { data: dataBytes, callback: parsed.callback }
    );
    if (depth === 0) scheduleFlush();
    return true;
  };
  if (typeof end === 'function') {
    stream.end = (cb?: () => void) => {
      depth = 0;
      flushNow();
      return cb === undefined ? end.call(stream) : end.call(stream, cb);
    };
  }
}
