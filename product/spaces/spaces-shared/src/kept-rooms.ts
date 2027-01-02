import { assert } from '@platform/assert-shared/singleton';
import { isPlainRecord } from '@platform/message-shared/message';
import {
  eraseRoomIdentity,
  type RoomIdentityErasure,
} from '@platform/room-shared/room-service';
import type { RoomState } from '@platform/room-shared/types';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import {
  canonicalJson,
  sha256Hex,
} from '@platform/sync-engine-shared/canonical';

export const KEPT_ROOM_FORMAT_VERSION = 1;
const SHA256_HEX_LENGTH = 64;
const MAX_KEPT_ROOM_BYTES = 16 * 1024 * 1024;

export type CompressedRoomState = {
  readonly formatVersion: typeof KEPT_ROOM_FORMAT_VERSION;
  readonly stateCompressed: string;
  readonly uncompressedBytes: number;
  readonly rawCompressedBytes: number;
  readonly contentSha256: string;
};

export type KeptRoomRow = {
  readonly topic: string;
  readonly space_id: string | null;
  readonly format_version: number | string;
  readonly state_compressed: string;
  readonly uncompressed_bytes: number | string;
  readonly content_sha256: string;
  readonly archived_at: string | null;
  readonly erased_at: string | null;
};

function base64ToBytes(encoded: string): Uint8Array<ArrayBuffer> {
  const binary = atob(encoded);
  assert.inRange(
    binary.length,
    0,
    MAX_KEPT_ROOM_BYTES,
    'kept room compressed payload exceeds maximum size'
  );
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

const BASE64_SLICE = 0x2000;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += BASE64_SLICE)
    binary += String.fromCharCode(
      ...bytes.subarray(offset, offset + BASE64_SLICE)
    );
  return btoa(binary);
}

async function pipeBytes(
  bytes: Uint8Array<ArrayBuffer>,
  stream: CompressionStream | DecompressionStream
): Promise<Uint8Array<ArrayBuffer>> {
  assert.inRange(
    bytes.byteLength,
    0,
    MAX_KEPT_ROOM_BYTES,
    'kept room payload exceeds maximum size'
  );
  const chunks: Uint8Array[] = [];
  let outputBytes = 0;
  const sink = new WritableStream<Uint8Array>({
    write(chunk) {
      outputBytes += chunk.byteLength;
      assert.inRange(
        outputBytes,
        0,
        MAX_KEPT_ROOM_BYTES,
        'kept room codec output exceeds maximum size'
      );
      chunks.push(chunk);
    },
  });
  await new Blob([bytes]).stream().pipeThrough(stream).pipeTo(sink);
  const output = new Uint8Array(outputBytes);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

function spaceIdOfTopic(topic: string): string | null {
  return topic.startsWith('space:') ? topic.slice('space:'.length) : null;
}

export async function compressRoomState(
  state: RoomState
): Promise<CompressedRoomState> {
  assert.ok(isPlainRecord(state), 'a kept room state must be a plain record');
  const canonical = canonicalJson(state);
  const rawBytes = new TextEncoder().encode(canonical);
  const compressed = await pipeBytes(
    rawBytes,
    new CompressionStream('deflate-raw')
  );
  const contentSha256 = sha256Hex(canonical);
  assert.equals(
    contentSha256.length,
    SHA256_HEX_LENGTH,
    'kept room content_sha256 must be a 64-character hex digest'
  );
  return {
    formatVersion: KEPT_ROOM_FORMAT_VERSION,
    stateCompressed: bytesToBase64(compressed),
    uncompressedBytes: rawBytes.byteLength,
    rawCompressedBytes: compressed.byteLength,
    contentSha256,
  };
}

export async function decompressRoomState(
  row: Pick<
    KeptRoomRow,
    'format_version' | 'state_compressed' | 'content_sha256'
  >,
  options: { readonly verifyHash?: boolean } = {}
): Promise<RoomState> {
  const version = Number(row.format_version);
  assert.equals(
    version,
    KEPT_ROOM_FORMAT_VERSION,
    `unsupported kept room format_version: ${String(row.format_version)}`
  );
  const compressed = base64ToBytes(row.state_compressed);
  const rawBytes = await pipeBytes(
    compressed,
    new DecompressionStream('deflate-raw')
  );
  const decoded = new TextDecoder().decode(rawBytes);
  const parsed: unknown = JSON.parse(decoded);
  if (!isPlainRecord(parsed)) {
    throw new Error('a kept room is a state');
  }
  if (options.verifyHash === true) {
    const actualSha = sha256Hex(canonicalJson(parsed));
    assert.equals(
      actualSha,
      row.content_sha256,
      'kept room content_sha256 mismatch after decompression'
    );
  }
  return parsed;
}

export async function readKeptRoomRowFromSql(
  tx: Pick<SqlTx, 'query'>,
  topic: string
): Promise<KeptRoomRow | null> {
  assert.nonEmptyString(topic, 'a kept room is known by its topic');
  const rows = await tx.query(
    sql<KeptRoomRow>`SELECT topic, space_id, format_version, state_compressed, uncompressed_bytes, content_sha256, archived_at, erased_at
      FROM spaces_kept_rooms
      WHERE topic = ${topic} AND deleted_at IS NULL`
  );
  return rows[0] ?? null;
}

export async function readKeptRoomRowsByTopicsFromSql(
  tx: Pick<SqlTx, 'query'>,
  topics: readonly string[]
): Promise<readonly KeptRoomRow[]> {
  if (topics.length === 0) return [];
  return tx.query(
    sql<KeptRoomRow>`SELECT topic, space_id, format_version, state_compressed, uncompressed_bytes, content_sha256, archived_at, erased_at
      FROM spaces_kept_rooms
      WHERE topic IN (${join(topics)}) AND deleted_at IS NULL`
  );
}

export async function readKeptRoomFromSql(
  tx: Pick<SqlTx, 'query'>,
  topic: string
): Promise<RoomState | null> {
  const row = await readKeptRoomRowFromSql(tx, topic);
  if (row === null) return null;
  return decompressRoomState(row);
}

export async function writeKeptRoomToSql(
  tx: SqlTx,
  args: {
    readonly topic: string;
    readonly state: RoomState;
    readonly nowIso: string;
    readonly createId: () => string;
    readonly erasedAt?: string | null;
  }
): Promise<CompressedRoomState> {
  assert.nonEmptyString(args.topic, 'a kept room is known by its topic');
  const packed = await compressRoomState(args.state);
  const spaceId = spaceIdOfTopic(args.topic);
  const id = args.createId();
  const erasedAt = args.erasedAt ?? null;
  await tx.run(
    sql`INSERT INTO spaces_kept_rooms (
        id, created_at, updated_at, deleted_at,
        topic, space_id, format_version, state_compressed,
        uncompressed_bytes, content_sha256, archived_at, erased_at
      ) VALUES (
        ${id}, ${args.nowIso}, ${args.nowIso}, NULL,
        ${args.topic}, ${spaceId}, ${packed.formatVersion}, ${packed.stateCompressed},
        ${packed.uncompressedBytes}, ${packed.contentSha256}, ${args.nowIso}, ${erasedAt}
      )
      ON CONFLICT (topic) DO UPDATE SET
        space_id = ${spaceId},
        format_version = ${packed.formatVersion},
        state_compressed = ${packed.stateCompressed},
        uncompressed_bytes = ${packed.uncompressedBytes},
        content_sha256 = ${packed.contentSha256},
        archived_at = ${args.nowIso},
        erased_at = COALESCE(${erasedAt}, spaces_kept_rooms.erased_at),
        updated_at = ${args.nowIso},
        deleted_at = NULL`
  );
  return packed;
}

export async function eraseKeptRoomRowInSql(
  tx: SqlTx,
  row: KeptRoomRow,
  erasure: RoomIdentityErasure,
  nowIso: string
): Promise<boolean> {
  const state = await decompressRoomState(row);
  const erased = eraseRoomIdentity(state, erasure);
  const packed = await compressRoomState(erased);
  const changed = packed.contentSha256 !== row.content_sha256;
  await tx.run(
    sql`UPDATE spaces_kept_rooms
      SET format_version = ${packed.formatVersion},
          state_compressed = ${packed.stateCompressed},
          uncompressed_bytes = ${packed.uncompressedBytes},
          content_sha256 = ${packed.contentSha256},
          erased_at = ${nowIso},
          updated_at = ${nowIso}
      WHERE topic = ${row.topic}`
  );
  return changed;
}

export async function eraseKeptRoomInSql(
  tx: SqlTx,
  topic: string,
  erasure: RoomIdentityErasure,
  nowIso: string
): Promise<boolean> {
  const row = await readKeptRoomRowFromSql(tx, topic);
  if (row === null) return false;
  return eraseKeptRoomRowInSql(tx, row, erasure, nowIso);
}
