type WriteCallback = (error?: Error | null) => void;

export type CoalescedWriteStream = {
  write(
    data: Uint8Array | string,
    encoding?: BufferEncoding | WriteCallback,
    callback?: WriteCallback
  ): boolean;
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

function passThrough(
  stream: CoalescedWriteStream,
  write: CoalescedWriteStream['write'],
  data: Uint8Array | string,
  args: WriteArgs
): boolean {
  if (args.callback !== undefined && args.encoding !== undefined) {
    return write.call(stream, data, args.encoding, args.callback);
  }
  if (args.callback !== undefined)
    return write.call(stream, data, args.callback);
  if (args.encoding !== undefined)
    return write.call(stream, data, args.encoding);
  return write.call(stream, data);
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
  let depth = 0;
  let pending: PendingWrite[] = [];
  stream.cork = () => {
    depth += 1;
  };
  stream.uncork = () => {
    if (depth === 0) return;
    depth -= 1;
    if (depth !== 0) return;
    const batch = pending;
    pending = [];
    if (batch.length === 0) return;
    writeBatch(stream, write, batch);
  };
  stream.write = (data, encodingOrCallback, callback) => {
    const parsed = writeArgs(encodingOrCallback, callback);
    if (depth === 0) return passThrough(stream, write, data, parsed);
    const dataBytes = bytesOf(data, parsed.encoding);
    pending.push(
      parsed.callback === undefined
        ? { data: dataBytes }
        : { data: dataBytes, callback: parsed.callback }
    );
    return true;
  };
}
