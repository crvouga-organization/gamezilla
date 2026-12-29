import { assert } from '@platform/assert-shared/singleton';
import type { BatchedSignal } from './batched-archive-http';
import { HOUR_MS } from './telemetry-archive-keys';

export const TELEMETRY_DOCUMENT_BYTES = 4 * 1024 * 1024;
export const TELEMETRY_KEPT_BYTES = 16 * 1024 * 1024;
export const TELEMETRY_VALUE_BYTES = 1_900_000;

const KEY_PREFIX = 'telemetry:part:v1:';
const KEYS_PER_CALL = 128;
const COMMA = new Uint8Array([','.charCodeAt(0)]);

export type TelemetryBatchStorage = {
  put(entries: Record<string, unknown>): Promise<void>;
  list(options: {
    readonly prefix: string;
  }): Promise<ReadonlyMap<string, unknown>>;
  delete(keys: string[]): Promise<unknown>;
};

export type TelemetryDocument = {
  readonly signal: BatchedSignal;
  readonly atMs: number;
  readonly id: string;
  readonly body: Uint8Array;
};

export type TelemetryPartsOptions = {
  readonly signal: BatchedSignal;
  readonly field: string;
  readonly storage: TelemetryBatchStorage;
  readonly write: (document: TelemetryDocument) => Promise<void>;
  readonly now: () => number;
  readonly createId: () => string;
};

export type TelemetryParts = {
  readonly save: (records: readonly Uint8Array[]) => Promise<boolean>;
  readonly flush: () => Promise<void>;
};

type Part = {
  readonly atMs: number;
  readonly id: string;
  readonly saved: Map<string, Uint8Array>;
  bytes: number;
  values: number;
  saving: number;
  isArchived: boolean;
  isFull: boolean;
};

function joined(pieces: readonly Uint8Array[]): Uint8Array {
  const length = pieces.reduce((bytes, piece) => bytes + piece.byteLength, 0);
  assert.nonNegativeInteger(length, 'joined pieces have a length');
  const out = new Uint8Array(length);
  let at = 0;
  for (const piece of pieces) {
    out.set(piece, at);
    at += piece.byteLength;
  }
  return out;
}

function listed(values: readonly Uint8Array[]): Uint8Array {
  return joined(
    values.flatMap((value, index) => (index === 0 ? [value] : [COMMA, value]))
  );
}

function valuesOf(records: readonly Uint8Array[]): readonly Uint8Array[] {
  const values: Uint8Array[][] = [];
  let bytes = Number.POSITIVE_INFINITY;
  for (const record of records) {
    bytes += record.byteLength + COMMA.byteLength;
    const last = values.at(-1);
    if (last !== undefined && bytes <= TELEMETRY_VALUE_BYTES) last.push(record);
    else {
      values.push([record]);
      bytes = record.byteLength;
    }
  }
  return values.map(listed);
}

function hourOf(atMs: number): number {
  return Math.floor(atMs / HOUR_MS);
}

function inCalls<T>(items: readonly T[]): readonly (readonly T[])[] {
  const calls = Math.ceil(items.length / KEYS_PER_CALL);
  assert.nonNegativeInteger(calls, 'storage calls must be a whole number');
  return Array.from({ length: calls }, (_, call) =>
    items.slice(call * KEYS_PER_CALL, (call + 1) * KEYS_PER_CALL)
  );
}

function partFrom(atMs: number, id: string): Part {
  return {
    atMs,
    id,
    saved: new Map(),
    bytes: 0,
    values: 0,
    saving: 0,
    isArchived: true,
    isFull: false,
  };
}

function keepIn(part: Part, key: string, value: Uint8Array): void {
  part.saved.set(key, value);
  part.isArchived = false;
}

function partKey(signal: BatchedSignal, part: Part, value: number): string {
  const at = String(part.atMs).padStart(13, '0');
  return `${KEY_PREFIX}${signal}:${at}:${part.id}:${String(value).padStart(8, '0')}`;
}

async function readParts(
  storage: TelemetryBatchStorage,
  signal: BatchedSignal
): Promise<Part[]> {
  const prefix = `${KEY_PREFIX}${signal}:`;
  const found = new Map<string, Part>();
  for (const [key, value] of await storage.list({ prefix })) {
    if (!(value instanceof Uint8Array)) continue;
    const [at, id, index] = key.slice(prefix.length).split(':');
    if (at === undefined || id === undefined || index === undefined) continue;
    const name = `${at}:${id}`;
    const part = found.get(name) ?? partFrom(Number(at), id);
    found.set(name, part);
    keepIn(part, key, value);
    part.bytes += value.byteLength + COMMA.byteLength;
    part.values = Math.max(part.values, Number(index) + 1);
  }
  return [...found.values()].sort((a, b) => a.atMs - b.atMs);
}

function createPartList(options: TelemetryPartsOptions, parts: Part[]) {
  const retire = (part: Part): void => {
    if (hourOf(part.atMs) !== hourOf(options.now())) part.isFull = true;
  };
  const roomFor = (bytes: number): Part => {
    for (const part of parts) {
      retire(part);
      if (part.bytes + bytes > TELEMETRY_DOCUMENT_BYTES) part.isFull = true;
    }
    const open = parts.find((part) => !part.isFull);
    if (open !== undefined) return open;
    const next = partFrom(options.now(), options.createId());
    parts.push(next);
    return next;
  };
  return {
    parts,
    retire,
    bytes: () => parts.reduce((bytes, part) => bytes + part.bytes, 0),
    place(value: Uint8Array) {
      const bytes = value.byteLength + COMMA.byteLength;
      const part = roomFor(bytes);
      part.bytes += bytes;
      part.saving += 1;
      const key = partKey(options.signal, part, part.values);
      part.values += 1;
      return {
        key,
        value,
        settle(isSaved: boolean): void {
          part.saving -= 1;
          if (isSaved) keepIn(part, key, value);
          else part.bytes -= bytes;
        },
      };
    },
    forget(part: Part) {
      parts.splice(parts.indexOf(part), 1);
    },
  };
}

type PartList = ReturnType<typeof createPartList>;
type Placed = ReturnType<PartList['place']>;

async function storePlaced(
  storage: TelemetryBatchStorage,
  placed: readonly Placed[]
): Promise<void> {
  let isSaved = false;
  try {
    for (const call of inCalls(placed))
      await storage.put(
        Object.fromEntries(call.map(({ key, value }) => [key, value]))
      );
    isSaved = true;
  } finally {
    for (const { settle } of placed) settle(isSaved);
  }
}

async function archivePart(
  options: TelemetryPartsOptions,
  list: PartList,
  part: Part
): Promise<void> {
  const keys = [...part.saved.keys()];
  if (!part.isArchived) {
    const encoder = new TextEncoder();
    await options.write({
      signal: options.signal,
      atMs: part.atMs,
      id: part.id,
      body: joined([
        encoder.encode(`{"${options.field}":[`),
        listed([...part.saved.values()]),
        encoder.encode(']}'),
      ]),
    });
    if (part.saved.size !== keys.length) return;
    part.isArchived = true;
  }
  if (!part.isFull || part.saving > 0) return;
  for (const call of inCalls(keys)) await options.storage.delete([...call]);
  list.forget(part);
}

export function createTelemetryParts(
  options: TelemetryPartsOptions
): TelemetryParts {
  let opening: Promise<PartList> | undefined;
  let saves: Promise<unknown> = Promise.resolve();
  let writes: Promise<unknown> = Promise.resolve();

  function open(): Promise<PartList> {
    opening ??= readParts(options.storage, options.signal)
      .then((parts) => createPartList(options, parts))
      .catch((error: unknown) => {
        opening = undefined;
        throw error;
      });
    return opening;
  }

  function archive(list: PartList, wanted: (part: Part) => boolean) {
    const archived = writes.then(async () => {
      const failures: unknown[] = [];
      for (const part of list.parts.filter(wanted))
        await archivePart(options, list, part).catch((error: unknown) =>
          failures.push(error)
        );
      if (failures.length > 0) throw failures[0];
    });
    writes = archived.catch(() => undefined);
    return archived;
  }

  async function saveNow(records: readonly Uint8Array[]): Promise<boolean> {
    const list = await open();
    const values = valuesOf(records);
    const bytes = values.reduce((sum, value) => sum + value.byteLength, 0);
    if (values.some((value) => value.byteLength > TELEMETRY_VALUE_BYTES))
      return false;
    if (list.bytes() + bytes > TELEMETRY_KEPT_BYTES) return false;
    await storePlaced(options.storage, values.map(list.place));
    if (list.parts.some((part) => part.isFull))
      archive(list, (part) => part.isFull).catch(() => undefined);
    return true;
  }

  return {
    save(records) {
      const saved = saves.then(() => saveNow(records));
      saves = saved.catch(() => undefined);
      return saved;
    },
    async flush() {
      const list = await open();
      for (const part of list.parts) list.retire(part);
      await archive(list, () => true);
    },
  };
}
