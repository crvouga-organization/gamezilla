import { findOpponentMutation } from '@product/game-matchmaking-shared/find-opponent-mutation';
import type { HarnessGame } from '@product/game-session-harness/harness-game';
import { opponentSearchGuard } from '@product/game-session-server/opponent-search-guard';
import { useUnfinishedGamesDecision } from '@product/permissions-client/use-can';
import { clientGatingLayer } from '@product/permissions-harness/client';
import { authorizeAppMutation } from '@product/permissions-shared/authorize-app-mutation';
import {
  CASE_NOW_MS,
  countInput,
  factsOf,
} from '@product/permissions-shared/people';
import { LIMIT } from '@product/permissions-shared/permission-catalog';
import { DEFAULT_PERMISSION_POLICY } from '@product/permissions-shared/permission-policy';
import { tableAnswer } from '@product/permissions-shared/reasons';
import {
  replayOperation,
  serverEnforcementLayer,
} from '@product/permissions-shared/server';
import {
  decideUnfinishedGames,
  unfinishedGamesOffer,
} from '@product/permissions-shared/unfinished-games-permission';
import type { DecisionLayer } from '@platform/dmn-shared/registry';
import { bindDecisions } from '@platform/dmn-shared/registry';
import type { Decision } from '@platform/permissions-shared/decision';
import { decideLimit } from '@platform/permissions-shared/decision';
import { policyAt } from '@platform/permissions-shared/policy';
import { resolveSubject } from '@platform/permissions-shared/resolve';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { gamesHeldTo } from '../conformance-world';
import { present } from '../present-value';
import { limitProbeChoice } from './limit-probe-choice';
import {
  GAME_SESSION_INPUT,
  LIMIT_SPACE,
  limitRooms,
  MULTIPLAYER_LIMIT_TABLES,
  seedUnfinishedGames,
  UNFINISHED_INPUT,
} from './unfinished-game-limit-world';

const GAMES = gamesHeldTo('specs/games/unfinished-game-limit.dmn');

const REASONS = {
  limit_reached: 'finish the current matched game',
  restricted: 'finish the current game session',
} as const;

function serverEnforcementIn(game: HarnessGame): DecisionLayer {
  const searchGuard = opponentSearchGuard(limitRooms(game));
  const matchmaking = game.shared.registration.capabilities.matchmaking;
  if (matchmaking === undefined)
    throw new Error(`${game.label} offers no finding an opponent`);
  return serverEnforcementLayer({
    tables: MULTIPLAYER_LIMIT_TABLES,
    reasons: REASONS,
    seed: seedUnfinishedGames(game),
    guard: async (ctx) => {
      await authorizeAppMutation(ctx);
      await searchGuard(ctx);
    },
    operationFor: () => async (c) => {
      const replay = replayOperation(findOpponentMutation, () => ({
        requestId: 'another-game',
        spaceId: LIMIT_SPACE,
        timeControl: limitProbeChoice(matchmaking),
      }));
      await replay({
        ...c,
        env: {
          ...c.env,
          turnGames: createTurnGames(GAMES.map((g) => g.shared.registration)),
        },
      });
    },
  });
}

function outputsOf(decision: Decision) {
  return {
    ...tableAnswer(decision, REASONS),
    offer: unfinishedGamesOffer(decision),
  };
}

bindDecisions({
  spec: 'unfinished-game-limit',
  layers: {
    'application decision': {
      observes: ['answer', 'reason', 'offer'],
      decide(input) {
        const policy = policyAt(DEFAULT_PERMISSION_POLICY, CASE_NOW_MS);
        return outputsOf(
          decideUnfinishedGames(
            decideLimit(
              policy,
              resolveSubject(policy, factsOf(input, CASE_NOW_MS), []),
              LIMIT.unfinishedMultiplayerGames,
              countInput(input, UNFINISHED_INPUT)
            ),
            countInput(input, GAME_SESSION_INPUT)
          )
        );
      },
    },
    ...Object.fromEntries(
      GAMES.map((game) => [
        `server enforcement in ${game.label}`,
        serverEnforcementIn(game),
      ])
    ),
    'client gating': clientGatingLayer({
      tables: MULTIPLAYER_LIMIT_TABLES,
      observes: ['answer', 'reason', 'offer'],
      seed: seedUnfinishedGames(present(GAMES[0], 'GAMES[0]')),
      probe: (input) => {
        const games = createQuery(
          () =>
            sql<{
              id: string;
            }>`SELECT id FROM chess_multiplayer_games WHERE outcome = ${'ongoing'} AND deleted_at IS NULL`
        );
        const decision = useUnfinishedGamesDecision(() => ({
          multiplayer: games.rows().length,
          gameSessions: countInput(input, GAME_SESSION_INPUT),
        }));
        return () => outputsOf(decision());
      },
    }),
  },
});
