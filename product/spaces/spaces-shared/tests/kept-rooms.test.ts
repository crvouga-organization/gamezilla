import { expect, mock, test } from 'bun:test';
import { createAttrNamespace } from '@platform/attribute-shared/attribute';
import { isPlainRecord } from '@platform/message-shared/message';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { RoomState } from '@platform/room-shared/types';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import {
  canonicalJson,
  sha256Hex,
} from '@platform/sync-engine-shared/canonical';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { openConformanceDb } from '@product/permissions-shared/world';
import { SPACES_PRIVACY } from '@product/spaces-shared/account-privacy';
import {
  compressRoomState,
  decompressRoomState,
  KEPT_ROOM_FORMAT_VERSION,
  readKeptRoomFromSql,
  readKeptRoomRowFromSql,
  writeKeptRoomToSql,
} from '@product/spaces-shared/kept-rooms';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { SPACES_TABLES } from '@product/spaces-shared/tables';

const ALICE = 'bd77dc60-49af-491b-91d4-21e8856ca939';
const BOB = '0b6f1f52-52f4-4c43-9d55-0d4d4a6d8a57';
const SPACE = 'f724f291-a735-477a-b014-e07c4d070f8c';
const TOPIC = `space:${SPACE}`;
const NOW = '2026-12-31T12:00:00.000Z';
const KEPT_ROOM_LIMIT_BYTES = 16 * 1024 * 1024;
const currentGame = createAttrNamespace('space', 'games').json(
  'current',
  (value) => {
    if (!isPlainRecord(value)) throw new Error('expected game state');
    return value;
  }
);

function envFor(actorId: string): MutationEnv {
  let seq = 0;
  return {
    actorId,
    deviceId: actorId,
    accountId: actorId,
    isAnon: false,
    now: () => new Date(NOW),
    serverNow: () => new Date(NOW),
    createId: () => `id-${String(++seq)}`,
  };
}

const SAMPLE_MOVES = [
  'e2e4',
  'e7e5',
  'g1f3',
  'b8c6',
  'f1b5',
  'a7a6',
  'b5a4',
  'g8f6',
  'e1g1',
  'f8e7',
  'f1e1',
  'b7b5',
  'a4b3',
  'd7d6',
  'c2c3',
  'e8g8',
  'h2h3',
  'c6b8',
  'd2d4',
  'b8d7',
  'b1d2',
  'c8b7',
  'b3c2',
  'f8e8',
  'd2f1',
  'e7f8',
  'f1g3',
  'g7g6',
  'a2a4',
  'c7c5',
  'd4d5',
  'c5c4',
  'c1g5',
  'h7h6',
  'g5e3',
  'd7c5',
  'd1d2',
  'g8h7',
  'g3h2',
  'f8g7',
] as const;

function realisticStoppedSpaceState(): RoomState {
  const entries = SAMPLE_MOVES.map((move, index) => ({
    id: `cmd-${String(index + 1).padStart(3, '0')}`,
    at: new Date(
      Date.parse(NOW) - (SAMPLE_MOVES.length - index) * 15_000
    ).toISOString(),
    by: index % 2 === 0 ? ALICE : BOB,
    kind: 'game-session/move',
    move,
    clockMs: 300_000 - index * 3_500,
    seq: index + 1,
  }));
  return {
    ...SpaceMembersRoomAttr.hostMemberId(ALICE),
    ...SpaceMembersRoomAttr.stopped(true),
    ...SpaceMembersRoomAttr.seats({
      [ALICE]: { joinedAt: '2026-12-31T11:40:00.000Z' },
      [BOB]: { joinedAt: '2026-12-31T11:40:30.000Z' },
    }),
    ...SpaceMembersRoomAttr.revisions({ [ALICE]: 1, [BOB]: 2 }),
    ...SpaceMembersRoomAttr.arrived({ [ALICE]: true, [BOB]: true }),
    ...SpaceMembersRoomAttr.restrictions([]),
    ...SpaceMembersRoomAttr.away({
      [ALICE]: entries.length,
      [BOB]: entries[0]?.clockMs ?? 0,
    }),
    ...currentGame({
      gameId: 'sample-game',
      matchId: 'match-9f2a1d8c-4a3b-4c5d-8e9f-001122334455',
      white: ALICE,
      black: BOB,
      outcome: 'white',
      reason: 'resignation',
      moves: entries,
    }),
  };
}

test('deflate-raw round-trips losslessly with canonical SHA-256 parity', async () => {
  const stateA: RoomState = {
    ...SpaceMembersRoomAttr.revisions({ z: 1, a: 2 }),
    ...SpaceMembersRoomAttr.away({ y: 3, x: 4 }),
  };
  const stateB: RoomState = {
    ...SpaceMembersRoomAttr.away({ x: 4, y: 3 }),
    ...SpaceMembersRoomAttr.revisions({ a: 2, z: 1 }),
  };
  const packedA = await compressRoomState(stateA);
  const packedB = await compressRoomState(stateB);
  expect(packedA.formatVersion).toBe(KEPT_ROOM_FORMAT_VERSION);
  expect(packedA.contentSha256).toBe(packedB.contentSha256);
  expect(packedA.contentSha256).toBe(sha256Hex(canonicalJson(stateA)));
  expect(packedA.stateCompressed).toBe(packedB.stateCompressed);

  const decoded = await decompressRoomState(
    {
      format_version: packedA.formatVersion,
      state_compressed: packedA.stateCompressed,
      content_sha256: packedA.contentSha256,
    },
    { verifyHash: true }
  );
  expect(decoded).toEqual(stateA);

  await expect(
    decompressRoomState(
      {
        format_version: packedA.formatVersion,
        state_compressed: packedA.stateCompressed,
        content_sha256: '0'.repeat(64),
      },
      { verifyHash: true }
    )
  ).rejects.toThrow('content_sha256 mismatch');
});

function paddedKeptRoom(byteLength: number) {
  const json = canonicalJson(SpaceMembersRoomAttr.stopped(true));
  return {
    format_version: KEPT_ROOM_FORMAT_VERSION,
    state_compressed: Bun.deflateSync(json.padEnd(byteLength)).toBase64(),
    content_sha256: sha256Hex(json),
  };
}

test('a kept room can expand to exactly 16 MiB', async () => {
  const row = paddedKeptRoom(KEPT_ROOM_LIMIT_BYTES);
  await expect(decompressRoomState(row, { verifyHash: true })).resolves.toEqual(
    SpaceMembersRoomAttr.stopped(true)
  );
});

test('a small kept room payload cannot expand one byte beyond 16 MiB', async () => {
  const row = paddedKeptRoom(KEPT_ROOM_LIMIT_BYTES + 1);
  expect(row.state_compressed.length).toBeLessThan(KEPT_ROOM_LIMIT_BYTES);
  await expect(decompressRoomState(row)).rejects.toThrow(
    'kept room codec output exceeds maximum size'
  );
});

test('realistic stopped shared space state compresses substantially', async () => {
  const state = realisticStoppedSpaceState();
  const packed = await compressRoomState(state);
  expect(packed.rawCompressedBytes).toBeLessThan(packed.uncompressedBytes);
  expect(packed.stateCompressed.length).toBeLessThan(packed.uncompressedBytes);
  const roundTripped = await decompressRoomState(
    {
      format_version: packed.formatVersion,
      state_compressed: packed.stateCompressed,
      content_sha256: packed.contentSha256,
    },
    { verifyHash: true }
  );
  expect(roundTripped).toEqual(state);
});

async function seedStoppedSpace(db: SqlTx) {
  await db.run(sql`INSERT INTO spaces (
        id, title, host_id, host_member_id, host_account_id,
        visibility, discoverable, stopped_at, ended_at, created_at, updated_at, deleted_at
      ) VALUES (
        ${SPACE}, ${'Evening match'}, ${ALICE}, ${ALICE}, ${ALICE},
        ${'private'}, ${false}, ${NOW}, ${NOW}, ${NOW}, ${NOW}, NULL
      )`);
  await db.run(sql`INSERT INTO spaces_users (
        id, space_id, user_id, created_by_account_id, joined, participation_revision,
        created_at, updated_at, deleted_at
      ) VALUES (
        ${'seat-alice'}, ${SPACE}, ${ALICE}, ${ALICE}, ${true}, ${1}, ${NOW}, ${NOW}, NULL
      )`);
}

function privacyRooms(
  eraseIdentity: RoomServicePort['eraseIdentity']
): RoomServicePort {
  function unexpectedCall(): never {
    throw new Error('kept room state must come from SQL');
  }
  return {
    read: unexpectedCall,
    hasAuthority: unexpectedCall,
    setAvailability: unexpectedCall,
    send: unexpectedCall,
    disconnect: unexpectedCall,
    sendAndDisconnect: unexpectedCall,
    eraseIdentity,
  };
}

test('SPACES_PRIVACY snapshots decompressed state and erases identity with updated digest and erased_at', async () => {
  const db = await openConformanceDb([...SPACES_TABLES, ...OUTBOX_TABLES]);
  try {
    await seedStoppedSpace(db);
    const original = realisticStoppedSpaceState();
    const before = await writeKeptRoomToSql(db, {
      topic: TOPIC,
      state: original,
      nowIso: NOW,
      createId: () => 'kept-1',
    });
    const env = envFor(ALICE);
    const eraseIdentity = mock<RoomServicePort['eraseIdentity']>(() =>
      Promise.resolve()
    );
    const rooms = privacyRooms(eraseIdentity);
    const snapshot = await db.transaction(async (raw) => {
      const { tx } = wrapMutationDb(raw, env);
      return SPACES_PRIVACY.snapshot({ tx, env }, rooms);
    });
    expect(eraseIdentity).not.toHaveBeenCalled();
    expect(snapshot).toMatchObject({
      keptRooms: [
        {
          topic: TOPIC,
          space_id: SPACE,
          format_version: 1,
          uncompressed_bytes: before.uncompressedBytes,
          content_sha256: before.contentSha256,
          erased_at: null,
          state: original,
        },
      ],
    });

    await db.transaction(async (raw) => {
      const { tx } = wrapMutationDb(raw, env);
      await SPACES_PRIVACY.erase({ tx, env }, rooms);
    });

    expect(eraseIdentity).toHaveBeenCalledTimes(1);
    expect(eraseIdentity).toHaveBeenCalledWith(
      TOPIC,
      ALICE,
      expect.stringContaining('former-person:')
    );
    const row = await readKeptRoomRowFromSql(db, TOPIC);
    expect(row).not.toBeNull();
    expect(row?.erased_at).toBe(NOW);
    expect(row?.content_sha256).not.toBe(before.contentSha256);
    const afterState = await readKeptRoomFromSql(db, TOPIC);
    expect(JSON.stringify(afterState)).not.toContain(ALICE);
    expect(JSON.stringify(afterState)).toContain(BOB);
    expect(JSON.stringify(afterState)).toContain('former-person:');
  } finally {
    await db.disconnect();
  }
});
