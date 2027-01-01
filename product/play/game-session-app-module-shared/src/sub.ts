import type { Mutation } from '@platform/sync-engine-shared/mutations-types';
import {
  createTurnGames,
  type RegisteredGame,
  type TurnGames,
} from '@platform/turn-game-shared/game-rules';
import { defineSub } from '@product/app-module-shared/manifest';
import { MULTIPLAYER_MUTATIONS } from '@product/game-matchmaking-shared/multiplayer-mutations';
import { multiplayerSpaceQuery } from '@product/game-matchmaking-shared/multiplayer-space-query';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { PROFILE_KEPT_QUERIES } from '@product/game-matchmaking-shared/profile-kept-games';
import {
  matchmakingStats,
  PROFILE_MATCH_QUERIES,
} from '@product/game-matchmaking-shared/profile-match-queries';
import {
  multiplayerSessionQuery,
  preloadMatchHistoryQuerySql,
} from '@product/match-projection-shared/multiplayer-session-query';
import {
  MULTIPLAYER_FOREIGN_TOPICS,
  MULTIPLAYER_TOPIC_MAP,
} from '@product/match-projection-shared/topic-map';
import { gameSessionPrivacy } from './account-privacy';
import {
  FINISHED_SESSIONS_TOPIC_MAP,
  finishedSessionsQuery,
} from './finished-sessions-query';
import { noteGameSessionSeatsMutation } from './game-session-seats';
import {
  GAME_SESSION_SEATS_TOPIC_MAP,
  gameSessionSeatsQuery,
} from './game-session-seats-query';
import {
  completeGameLesson,
  lessonCompletions,
  lessonCompletionTopic,
  myLessonCompletions,
  resetGameLessonProgress,
} from './lesson-completions';
import { finishedSessions, GAME_SESSION_SEATS_TABLES } from './tables';

const GAME_SESSION_PARTS = {
  name: 'game-session' as const,
  tables: [
    ...MULTIPLAYER_TABLES,
    ...GAME_SESSION_SEATS_TABLES,
    finishedSessions,
    lessonCompletions,
  ],
  readsForeign: ['profile', 'spaces', 'friends_blocks'],
  topicMap: {
    ...MULTIPLAYER_TOPIC_MAP,
    ...GAME_SESSION_SEATS_TOPIC_MAP,
    ...FINISHED_SESSIONS_TOPIC_MAP,
    game_lesson_completions: lessonCompletionTopic,
  },
  foreignTopics: MULTIPLAYER_FOREIGN_TOPICS,
  queries: [
    multiplayerSessionQuery,
    multiplayerSpaceQuery,
    gameSessionSeatsQuery,
    finishedSessionsQuery,
    myLessonCompletions,
    matchmakingStats,
    ...PROFILE_MATCH_QUERIES,
    ...PROFILE_KEPT_QUERIES,
  ],
  sessionQueries: [
    'chessMultiplayerSession',
    gameSessionSeatsQuery.name,
    myLessonCompletions.name,
  ],
};

export function createGameSessionSub(games: readonly RegisteredGame[]) {
  return defineSub({
    ...GAME_SESSION_PARTS,
    turnGames: games,
    accountPrivacy: gameSessionPrivacy(async () => createTurnGames(games)),
    mutations: async () => {
      await preloadMatchHistoryQuerySql();
      return [
        ...MULTIPLAYER_MUTATIONS,
        noteGameSessionSeatsMutation,
        completeGameLesson,
        resetGameLessonProgress,
      ];
    },
  });
}

function withDeferredTurnGames(
  mutation: Mutation<unknown>,
  loadTurnGames: () => Promise<TurnGames>,
  scope: 'everywhere' | 'server'
): Mutation<unknown> {
  if (mutation.execution === 'server') return mutation;
  const prepare = mutation.prepare;
  return {
    ...mutation,
    ...(prepare === undefined || scope === 'server'
      ? {}
      : {
          prepare: async (ctx, args) => {
            const turnGames = await loadTurnGames();
            return prepare({ ...ctx, env: { ...ctx.env, turnGames } }, args);
          },
        }),
    run: async (ctx, args) => {
      if (scope === 'server' && ctx.env.serverNow === undefined)
        return mutation.run(ctx, args);
      const turnGames = await loadTurnGames();
      return mutation.run({ ...ctx, env: { ...ctx.env, turnGames } }, args);
    },
  };
}

export function createDeferredGameSessionSub(
  loadTurnGames: () => Promise<TurnGames>
) {
  return defineSub({
    ...GAME_SESSION_PARTS,
    accountPrivacy: gameSessionPrivacy(loadTurnGames),
    mutations: async () => {
      await preloadMatchHistoryQuerySql();
      const multiplayerMutations: readonly Mutation<unknown>[] =
        MULTIPLAYER_MUTATIONS;
      return [
        ...multiplayerMutations.map((mutation) =>
          withDeferredTurnGames(mutation, loadTurnGames, 'everywhere')
        ),
        withDeferredTurnGames(
          noteGameSessionSeatsMutation,
          loadTurnGames,
          'server'
        ),
        completeGameLesson,
        resetGameLessonProgress,
      ];
    },
  });
}
