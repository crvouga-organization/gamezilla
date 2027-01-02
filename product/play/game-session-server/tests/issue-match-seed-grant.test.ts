import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { createMultiplayerGame } from '@product/game-matchmaking-shared/game-creation';
import { verifyMatchGrantToken } from '@product/game-matchmaking-shared/match-grant';
import { matchRoomTopic } from '@product/game-matchmaking-shared/match-room';
import { hashControlToken } from '@product/game-matchmaking-shared/multiplayer-device-control';
import { issueMatchSeedGrant } from '@product/game-session-server/multiplayer-room-server';
import { GAMES, NOW_MS, openRoomDb } from './opponent-search-fixture';

const SECRET = 'issue-match-seed-grant-test-secret-0123456789abcdef';

test('issueMatchSeedGrant mints verifiable grants for seated opening players with standalone controls and denies outsiders, blocks, advanced, and ended games', async () => {
  const db = await openRoomDb();
  try {
    const aliceHash = await hashControlToken('alice-dev-tok');
    const bobHash = await hashControlToken('bob-dev-tok');
    await db.run(sql`INSERT INTO chess_multiplayer_device_control
      (id, owner_id, client_id, token_hash, epoch)
      VALUES
        ('alice', 'alice', 'alice-tab', ${aliceHash}, 2),
        ('bob', 'bob', 'bob-phone', ${bobHash}, 5)`);
    await db.transaction((tx) =>
      createMultiplayerGame(
        tx,
        {
          id: 'grant-game-1',
          whiteId: 'alice',
          blackId: 'bob',
          timeControl: '5+0',
          stakes: 'rated',
          rematchOf: null,
          nowMs: NOW_MS,
          createId: () => 'evt-1',
        },
        GAMES
      )
    );
    const topic = matchRoomTopic('grant-game-1');
    const mintFor = (
      memberId: string,
      accountId: string | null = memberId,
      targetTopic = topic
    ) =>
      issueMatchSeedGrant({
        db,
        topic: targetTopic,
        actor: { memberId, deviceId: `dev-${memberId}`, accountId },
        nowMs: NOW_MS,
        secret: SECRET,
      });

    // Non-match topic & anonymous actor return null
    expect(await mintFor('alice', 'alice', 'space:alice')).toBeNull();
    expect(await mintFor('alice', null)).toBeNull();
    expect(await mintFor('outsider')).toBeNull();

    // Seated players receive verifiable grants containing game + both controls
    for (const player of ['alice', 'bob'] as const) {
      const token = await mintFor(player);
      expect(token).not.toBeNull();
      const verified = await verifyMatchGrantToken(token ?? '', {
        secret: SECRET,
        expectedTopic: topic,
        expectedActorId: player,
        nowMs: NOW_MS + 1_000,
      });
      expect(verified.ok).toBe(true);
      if (verified.ok) {
        expect(verified.claims.game.id).toBe('grant-game-1');
        expect(verified.claims.game.stakes).toBe('rated');
        expect(verified.claims.game.time_control).toBe('5+0');
        expect(verified.claims.controls).toHaveLength(2);
      }
    }

    // Active block in either direction denies grant issuance
    const iso = new Date(NOW_MS).toISOString();
    await db.run(sql`INSERT INTO friends_blocks
      (id, blocker_id, blocked_id, created_at, updated_at, deleted_at)
      VALUES ('blk-1', 'alice', 'bob', ${iso}, ${iso}, ${null})`);
    expect(await mintFor('alice')).toBeNull();
    expect(await mintFor('bob')).toBeNull();
    await db.run(sql`DELETE FROM friends_blocks WHERE id = 'blk-1'`);

    // Advanced game (revision > 0) returns null (no longer opening)
    await db.run(
      sql`UPDATE chess_multiplayer_games SET revision = 1 WHERE id = 'grant-game-1'`
    );
    expect(await mintFor('alice')).toBeNull();

    // Finished game returns null
    await db.run(
      sql`UPDATE chess_multiplayer_games SET revision = 0, outcome = 'white' WHERE id = 'grant-game-1'`
    );
    expect(await mintFor('alice')).toBeNull();
  } finally {
    await db.disconnect();
  }
});
