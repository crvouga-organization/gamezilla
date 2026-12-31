import type { DecisionLayer } from '@platform/dmn-shared/registry';
import { bindDecisions } from '@platform/dmn-shared/registry';
import sql from '@platform/sql-shared/sql';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { MATCH_ROOM_MODULE } from '@product/game-matchmaking-shared/match-room';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import type { HarnessGame } from '@product/game-session-harness/harness-game';
import { multiplayerRoomGrants } from '@product/game-session-server/multiplayer-room-server';
import { spaceRolesApplicationLayer } from '@product/permissions-harness/application';
import { clientGatingLayer } from '@product/permissions-harness/client';
import { DMN_INPUT } from '@product/permissions-shared/people';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { ServerCase } from '@product/permissions-shared/server';
import {
  OperationRefused,
  serverEnforcementLayer,
} from '@product/permissions-shared/server';
import {
  SPACE_ID,
  SPACE_TABLES,
} from '@product/space-server-harness/space-tables';
import { useSpaceCan } from '@product/spaces-client/use-space-can';
import {
  memberIdOf,
  seedPlaceInSpace,
  seedPlaceInSpaceOnDevice,
} from '@product/spaces-harness/space-decision-world';
import { gamesHeldTo } from '../conformance-world';

const GAMES = gamesHeldTo('product/play/specs/matched-game-watch-access.dmn');

const watchedGame = (game: HarnessGame) => `watched-${game.shared.id}`;

function seedWatchedGame(game: HarnessGame) {
  return async (c: ServerCase) => {
    await seedPlaceInSpace(c);
    const id = watchedGame(game);
    const stamp = c.env.now().toISOString();
    await c.db.run(sql`INSERT INTO chess_multiplayer_games
      (id, match_id, white_id, black_id, fen, pgn, revision, turn, outcome, reason, created_at, updated_at, deleted_at)
      SELECT ${id}, ${`match-${id}`}, host_member_id, ${'opponent'}, ${game.shared.registration.rules.initial()},
        ${''}, ${0}, host_member_id, ${'ongoing'}, ${null}, ${stamp}, ${stamp}, ${null}
      FROM spaces WHERE id = ${SPACE_ID}`);
    await c.db.run(sql`INSERT INTO chess_multiplayer_players (id, owner_id, game_id)
      SELECT ${`player-${id}`}, host_member_id, ${id} FROM spaces WHERE id = ${SPACE_ID}`);
  };
}

function serverEnforcementIn(game: HarnessGame): DecisionLayer {
  return serverEnforcementLayer({
    tables: [...SPACE_TABLES, ...MULTIPLAYER_TABLES, ...FRIENDS_TABLES],
    seed: seedWatchedGame(game),
    operationFor: () => async (c) => {
      const grants = await multiplayerRoomGrants({
        db: c.db,
        topic: `${MATCH_ROOM_MODULE}:${watchedGame(game)}`,
        nowMs: c.nowMs,
        actor: {
          memberId: memberIdOf(c),
          accountId: c.env.accountId ?? null,
          deviceId: c.env.deviceId,
        },
      });
      if (!grants.includes(PERMISSION.gameMultiplayerWatch))
        throw new OperationRefused('not in the space');
    },
  });
}

const application = spaceRolesApplicationLayer();
bindDecisions({
  spec: 'matched-game-watch-access',
  layers: {
    'application decision': {
      observes: ['answer'],
      decide: (input, context) =>
        application.decide(
          { ...input, [DMN_INPUT.capability]: 'watch a matched game' },
          context
        ),
    },
    ...Object.fromEntries(
      GAMES.map((game) => [
        `server enforcement in ${game.label}`,
        serverEnforcementIn(game),
      ])
    ),
    'client gating': clientGatingLayer({
      tables: SPACE_TABLES,
      seed: seedPlaceInSpaceOnDevice,
      probe: () => {
        const can = useSpaceCan(SPACE_ID, PERMISSION.gameMultiplayerWatch);
        return () => ({ answer: can() ? 'yes' : 'no' });
      },
    }),
  },
});
