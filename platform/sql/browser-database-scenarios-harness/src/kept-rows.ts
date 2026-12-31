import { assert } from '@platform/assert-shared/singleton';
import type {
  OriginFiles,
  StoredFile,
} from '@platform/browser-model-harness/origin-files';
import sql from '@platform/sql-shared/sql';
import type { Database } from '@sqlite.org/sqlite-wasm';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';

export const DATA_STARTS_AT = 4_096;
const PATH_BYTES = 512;
const LOG_HEADER_BYTES = 32;
const FRAME_HEADER_BYTES = 24;
const BIG_ENDIAN_LOG = 0x377f0683;
const MOST_BYTES = 50_000_000;

export type KeptRow = {
  readonly place: number;
  readonly work: number;
  readonly part: number;
  readonly seen: number | null;
};

export const ROWS = sql<KeptRow>`SELECT place, work, part, seen FROM work ORDER BY place`;
export const WORK_TABLE = sql`SELECT 1 FROM sqlite_schema WHERE name = 'work'`;

const { oo1, capi, wasm } = await sqlite3InitModule();

export type Kept =
  | { readonly state: 'absent' | 'unreadable'; readonly rows: readonly [] }
  | { readonly state: 'readable'; readonly rows: readonly KeptRow[] };

function pathOf({ bytes }: StoredFile): string {
  const written = bytes.subarray(0, PATH_BYTES);
  const end = written.indexOf(0);
  return new TextDecoder().decode(
    end === -1 ? written : written.subarray(0, end)
  );
}

type Pool = Pick<OriginFiles, 'filesIn' | 'changes'>;

export function mainFiles(
  files: Pick<OriginFiles, 'filesIn'>,
  database: string
): readonly StoredFile[] {
  return files
    .filesIn('sqlite-web', database, '.opaque')
    .filter((one) => pathOf(one) === `/${database}.sqlite3`);
}

function contentAt(
  files: readonly StoredFile[],
  path: string
): Uint8Array<ArrayBuffer> | null {
  const file = files.find((one) => pathOf(one) === path);
  return file === undefined || file.size <= DATA_STARTS_AT
    ? null
    : file.bytes.slice(DATA_STARTS_AT, file.size);
}

type Sum = readonly [number, number];

function sumOf(
  view: DataView,
  isLittleEndian: boolean,
  [first, second]: Sum
): Sum {
  let one = first;
  let two = second;
  for (let at = 0; at < view.byteLength; at += 8) {
    one = (one + view.getUint32(at, isLittleEndian) + two) >>> 0;
    two = (two + view.getUint32(at + 4, isLittleEndian) + one) >>> 0;
  }
  return [one, two];
}

type Frame = {
  readonly page: number;
  readonly pagesAfterCommit: number;
  readonly content: Uint8Array;
};

function framesOf(log: Uint8Array): readonly Frame[] {
  if (log.byteLength < LOG_HEADER_BYTES) return [];
  const view = new DataView(log.buffer, log.byteOffset, log.byteLength);
  const isLittleEndian = view.getUint32(0) !== BIG_ENDIAN_LOG;
  const pageBytes = view.getUint32(8);
  const frameBytes = FRAME_HEADER_BYTES + pageBytes;
  assert.positive(frameBytes, 'a frame of the log has a size');
  const most = Math.floor((log.byteLength - LOG_HEADER_BYTES) / frameBytes);
  const part = (at: number, length: number): DataView =>
    new DataView(log.buffer, log.byteOffset + at, length);
  const frames: Frame[] = [];
  let sum = sumOf(part(0, 24), isLittleEndian, [0, 0]);
  for (let frame = 0; frame < most; frame += 1) {
    const at = LOG_HEADER_BYTES + frame * frameBytes;
    const isOfThisLog =
      view.getUint32(at + 8) === view.getUint32(16) &&
      view.getUint32(at + 12) === view.getUint32(20);
    sum = sumOf(part(at, 8), isLittleEndian, sum);
    sum = sumOf(part(at + FRAME_HEADER_BYTES, pageBytes), isLittleEndian, sum);
    const isWhole =
      view.getUint32(at + 16) === sum[0] && view.getUint32(at + 20) === sum[1];
    if (!isOfThisLog || !isWhole) break;
    frames.push({
      page: view.getUint32(at),
      pagesAfterCommit: view.getUint32(at + 4),
      content: log.subarray(at + FRAME_HEADER_BYTES, at + frameBytes),
    });
  }
  return frames;
}

function withLog(
  main: Uint8Array<ArrayBuffer>,
  log: Uint8Array | null
): Uint8Array<ArrayBuffer> {
  const frames = log === null ? [] : framesOf(log);
  const commit = frames.findLastIndex(
    ({ pagesAfterCommit }) => pagesAfterCommit > 0
  );
  const [first] = frames;
  if (first === undefined || commit === -1) return main;
  const pageBytes = first.content.byteLength;
  const pages = frames[commit]?.pagesAfterCommit ?? 0;
  const imageBytes = pages * pageBytes;
  assert.inRange(imageBytes, 0, MOST_BYTES, 'a simulated database is small');
  const image = new Uint8Array(imageBytes);
  image.set(main.subarray(0, image.byteLength));
  for (const { page, content } of frames.slice(0, commit + 1))
    if (page <= pages) image.set(content, (page - 1) * pageBytes);
  return image;
}

function isKeptRow(row: unknown): row is KeptRow {
  return (
    typeof row === 'object' &&
    row !== null &&
    'place' in row &&
    'work' in row &&
    'part' in row &&
    'seen' in row
  );
}

function loadInto(reader: Database, image: Uint8Array): void {
  const { byteLength } = image;
  const flags =
    capi.SQLITE_DESERIALIZE_FREEONCLOSE | capi.SQLITE_DESERIALIZE_RESIZEABLE;
  reader.checkRc(
    capi.sqlite3_deserialize(
      reader,
      'main',
      wasm.allocFromTypedArray(image),
      byteLength,
      byteLength,
      flags
    )
  );
}

function rowsIn(image: Uint8Array<ArrayBuffer>): Kept {
  if (image.byteLength === 0) return { state: 'readable', rows: [] };
  image.fill(1, 18, 20);
  const reader = new oo1.DB(':memory:', 'c');
  try {
    loadInto(reader, image);
    const [table] = reader.selectObjects(WORK_TABLE.sql);
    const rows = table === undefined ? [] : reader.selectObjects(ROWS.sql);
    return { state: 'readable', rows: rows.filter(isKeptRow) };
  } catch {
    return { state: 'unreadable', rows: [] };
  } finally {
    reader.close();
  }
}

export function keptRowsReader(files: Pool, database: string): () => Kept {
  let readAt = -1;
  let kept: Kept = { state: 'absent', rows: [] };
  return () => {
    if (files.changes() === readAt) return kept;
    readAt = files.changes();
    const pool = files.filesIn('sqlite-web', database, '.opaque');
    const main = contentAt(pool, `/${database}.sqlite3`);
    const log = contentAt(pool, `/${database}.sqlite3-wal`);
    if (main === null && log === null) kept = { state: 'absent', rows: [] };
    else kept = rowsIn(withLog(main ?? new Uint8Array(0), log));
    return kept;
  };
}
