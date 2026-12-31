import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { MATCH_NOT_IN_ROOM } from '@product/game-matchmaking-shared/match-intent';
import {
  matchRoomGame,
  SubmitMatchMove,
} from '@product/game-matchmaking-shared/match-room';
import {
  type ClientMatchDecisionKind,
  SubmitMatchDecision,
} from '@product/game-matchmaking-shared/simulation-execution';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import {
  createAuthoritativeFixture,
  MINI_CHESS,
} from './authoritative-turn-match-fixture';

const GAME_ID = 'decided-on-a-device';
const PLAYER_GRANTS = [
  PERMISSION.gameMultiplayerWatch,
  PERMISSION.gameMultiplayerPlay,
  PERMISSION.gameMultiplayerResign,
];

async function openMatch() {
  const f = await createAuthoritativeFixture(MINI_CHESS, GAME_ID, async () => ({
    ...SpaceMembersRoomAttr.hostMemberId('alice'),
    ...SpaceMembersRoomAttr.stopped(false),
  }));
  const alice = (await f.connect('alice', PLAYER_GRANTS)).client;
  const bob = (await f.connect('bob', PLAYER_GRANTS)).client;
  const decide = (kind: ClientMatchDecisionKind, gameId = GAME_ID) =>
    alice
      .command(SubmitMatchDecision({ gameId, kind, spaceId: 'alice-space' }))
      .wait();
  const playOpening = async () => {
    for (const [player, revision, uci] of [
      [alice, 0, 'f2f3'],
      [bob, 1, 'e7e5'],
    ] as const) {
      f.time.clock.advance(2_000);
      const move = SubmitMatchMove({ gameId: GAME_ID, revision, uci });
      expect((await player.command(move).wait()).kind).toBe('committed');
    }
  };
  const inRoom = () =>
    present(matchRoomGame(f.server().getCommittedState()), 'the match');
  return { f, decide, playOpening, inRoom };
}

// regression: match-decision-refused-by-the-players-own-device
test('a player who leaves a match before both have moved ends it from their device', async () => {
  const { f, decide, inRoom } = await openMatch();
  try {
    expect(await decide('abort')).toMatchObject({ kind: 'committed' });
    expect(inRoom().outcome).toBe('aborted');
  } finally {
    await f.dispose();
  }
});

test('a player offers a draw and then resigns from their device', async () => {
  const { f, decide, playOpening, inRoom } = await openMatch();
  try {
    await playOpening();
    expect(await decide('offer-draw')).toMatchObject({ kind: 'committed' });
    expect(inRoom().draw_offer_by).toBe('alice');
    expect(await decide('resign')).toMatchObject({ kind: 'committed' });
    expect(inRoom().outcome).toBe('black');
  } finally {
    await f.dispose();
  }
});

test('a decision about a match this room does not hold is refused before it is sent', async () => {
  const { f, decide, inRoom } = await openMatch();
  try {
    expect(await decide('resign', 'another-match')).toMatchObject({
      kind: 'refused',
      source: 'local',
      error: { code: MATCH_NOT_IN_ROOM },
    });
    expect(inRoom().outcome).toBe('ongoing');
  } finally {
    await f.dispose();
  }
});
