import { assert } from '@platform/assert-shared/singleton';
import type { DurableObjectKvTransaction } from './types';

export const PACK_FROM_CHARACTERS = Number.MAX_SAFE_INTEGER;
const MOST_BYTES_A_CHARACTER = 4;

type PackedRow = { readonly _packed: Uint8Array<ArrayBuffer> };

type ListOptions = Parameters<DurableObjectKvTransaction['list']>[0];

function isPacked(row: unknown): row is PackedRow {
  return (
    typeof row === 'object' &&
    row !== null &&
    '_packed' in row &&
    row._packed instanceof Uint8Array
  );
}

function sentThrough(
  codec: CompressionStream | DecompressionStream,
  part: BlobPart
): Response {
  return new Response(new Blob([part]).stream().pipeThrough(codec));
}

async function pack(row: unknown, packFrom: number): Promise<unknown> {
  const text = JSON.stringify(row);
  if (text.length < packFrom) return row;
  const bytes = await sentThrough(
    new CompressionStream('deflate-raw'),
    text
  ).arrayBuffer();
  assert.inRange(
    bytes.byteLength,
    1,
    text.length * MOST_BYTES_A_CHARACTER,
    'a packed row holds what was put in, and little more'
  );
  return { _packed: new Uint8Array(bytes) } satisfies PackedRow;
}

async function unpack(row: unknown): Promise<unknown> {
  if (!isPacked(row)) return row;
  return sentThrough(
    new DecompressionStream('deflate-raw'),
    row._packed
  ).json();
}

async function mapped(
  rows: Iterable<readonly [string, unknown]>,
  change: (row: unknown) => Promise<unknown>
): Promise<readonly (readonly [string, unknown])[]> {
  return Promise.all(
    [...rows].map(async ([key, row]) => [key, await change(row)] as const)
  );
}

export class PackedRows implements DurableObjectKvTransaction {
  constructor(
    private readonly rows: DurableObjectKvTransaction,
    protected readonly packFrom = PACK_FROM_CHARACTERS
  ) {
    assert.defined(rows, 'packed rows need a place to be stored');
    assert.positive(packFrom, 'rows are packed from a length on');
  }

  async get<T>(key: string): Promise<T | undefined>;
  async get(key: string): Promise<unknown> {
    return unpack(await this.rows.get(key));
  }

  async list<T>(options?: ListOptions): Promise<Map<string, T>>;
  async list(options?: ListOptions): Promise<Map<string, unknown>> {
    return new Map(await mapped(await this.rows.list(options), unpack));
  }

  async put(key: string, value: unknown): Promise<void>;
  async put(entries: Record<string, unknown>): Promise<void>;
  async put(
    key: string | Record<string, unknown>,
    value?: unknown
  ): Promise<void> {
    if (typeof key === 'string')
      return this.rows.put(key, await pack(value, this.packFrom));
    const packed = await mapped(Object.entries(key), (row) =>
      pack(row, this.packFrom)
    );
    return this.rows.put(Object.fromEntries(packed));
  }

  delete(key: string): Promise<boolean> {
    return this.rows.delete(key);
  }
}
