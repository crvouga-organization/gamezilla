import type { Mutation } from '@platform/sync-engine-shared/mutations-types';
import {
  createTurnGames,
  type RegisteredGame,
  type TurnGames,
} from '@platform/turn-game-shared/game-rules';
import { defineSub } from '@product/app-module-shared/manifest';
import { MULTIPLAYER_MUTATIONS } from '@product/game-matchmaking-shared/multiplayer-mutations';
import { multiplayerSessionQuery } from '@product/game-matchmaking-shared/multiplayer-session-query';
import { multiplayerSpaceQuery } from '@product/game-matchmaking-shared/multiplayer-space-query';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import {
  matchmakingStats,
  PROFILE_MATCH_QUERIES,
} from '@product/game-matchmaking-shared/profile-match-queries';
import {
  MULTIPLAYER_FOREIGN_TOPICS,
  MULTIPLAYER_TOPIC_MAP,
} from '@product/game-matchmaking-shared/topic-map';
import { gameSessionPrivacy } from './account-privacy';
import {
  GAME_SESSION_SEATS_TABLES,
  GAME_SESSION_SEATS_TOPIC_MAP,
  gameSessionSeatsQuery,
  noteGameSessionSeatsMutation,
} from './game-session-seats';
import {
  completeGameLesson,
  lessonCompletions,
  lessonCompletionTopic,
  myLessonCompletions,
  resetGameLessonProgress,
} from './lesson-completions';

export function createGameSessionSub(games: readonly RegisteredGame[]) {
  return defineSub({
    name: 'game-session',
    turnGames: games,
    tables: [
      ...MULTIPLAYER_TABLES,
      ...GAME_SESSION_SEATS_TABLES,
      lessonCompletions,
    ],
    readsForeign: ['profile', 'spaces'],
    topicMap: {
      ...MULTIPLAYER_TOPIC_MAP,
      ...GAME_SESSION_SEATS_TOPIC_MAP,
      game_lesson_completions: lessonCompletionTopic,
    },
    foreignTopics: MULTIPLAYER_FOREIGN_TOPICS,
    accountPrivacy: gameSessionPrivacy(async () => createTurnGames(games)),
    queries: [
      multiplayerSessionQuery,
      multiplayerSpaceQuery,
      gameSessionSeatsQuery,
      myLessonCompletions,
      matchmakingStats,
      ...PROFILE_MATCH_QUERIES,
    ],
    sessionQueries: [
      'chessMultiplayerSession',
      gameSessionSeatsQuery.name,
      myLessonCompletions.name,
    ],
    mutations: async () => [
      ...MULTIPLAYER_MUTATIONS,
      noteGameSessionSeatsMutation,
      completeGameLesson,
      resetGameLessonProgress,
    ],
  });
}

function withDeferredTurnGames(
  mutation: Mutation<unknown>,
  loadTurnGames: () => Promise<TurnGames>
): Mutation<unknown> {
  const prepare = mutation.prepare;
  return {
    ...mutation,
    ...(prepare === undefined
      ? {}
      : {
          prepare: async (ctx, args) => {
            const turnGames = await loadTurnGames();
            return prepare({ ...ctx, env: { ...ctx.env, turnGames } }, args);
          },
        }),
    run: async (ctx, args) => {
      const turnGames = await loadTurnGames();
      return mutation.run({ ...ctx, env: { ...ctx.env, turnGames } }, args);
    },
  };
}

export function createDeferredGameSessionSub(
  loadTurnGames: () => Promise<TurnGames>
) {
  return defineSub({
    name: 'game-session',
    tables: [
      ...MULTIPLAYER_TABLES,
      ...GAME_SESSION_SEATS_TABLES,
      lessonCompletions,
    ],
    readsForeign: ['profile', 'spaces'],
    topicMap: {
      ...MULTIPLAYER_TOPIC_MAP,
      ...GAME_SESSION_SEATS_TOPIC_MAP,
      game_lesson_completions: lessonCompletionTopic,
    },
    foreignTopics: MULTIPLAYER_FOREIGN_TOPICS,
    accountPrivacy: gameSessionPrivacy(loadTurnGames),
    queries: [
      multiplayerSessionQuery,
      multiplayerSpaceQuery,
      gameSessionSeatsQuery,
      myLessonCompletions,
      matchmakingStats,
      ...PROFILE_MATCH_QUERIES,
    ],
    sessionQueries: [
      'chessMultiplayerSession',
      gameSessionSeatsQuery.name,
      myLessonCompletions.name,
    ],
    mutations: async () => {
      const multiplayerMutations: readonly Mutation<unknown>[] =
        MULTIPLAYER_MUTATIONS;
      return [
        ...multiplayerMutations.map((mutation) =>
          withDeferredTurnGames(mutation, loadTurnGames)
        ),
        noteGameSessionSeatsMutation,
        completeGameLesson,
        resetGameLessonProgress,
      ];
    },
  });
}
