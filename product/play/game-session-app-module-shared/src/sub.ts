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
  FINISHED_SESSIONS_TOPIC_MAP,
  finishedSessionsQuery,
} from './finished-sessions-query';
import {
  gameControlTopic,
  myGameControls,
  saveGameControl,
} from './game-controls';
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
import {
  finishedSessions,
  GAME_SESSION_SEATS_TABLES,
  gameControls,
} from './tables';

const GAME_SESSION_PARTS = {
  name: 'game-session' as const,
  tables: [
    ...MULTIPLAYER_TABLES,
    ...GAME_SESSION_SEATS_TABLES,
    finishedSessions,
    gameControls,
    lessonCompletions,
  ],
  readsForeign: ['profile', 'spaces'],
  topicMap: {
    ...MULTIPLAYER_TOPIC_MAP,
    ...GAME_SESSION_SEATS_TOPIC_MAP,
    ...FINISHED_SESSIONS_TOPIC_MAP,
    game_controls: gameControlTopic,
    game_lesson_completions: lessonCompletionTopic,
  },
  foreignTopics: MULTIPLAYER_FOREIGN_TOPICS,
  queries: [
    multiplayerSessionQuery,
    multiplayerSpaceQuery,
    gameSessionSeatsQuery,
    finishedSessionsQuery,
    myGameControls,
    myLessonCompletions,
    matchmakingStats,
    ...PROFILE_MATCH_QUERIES,
  ],
  sessionQueries: [
    'chessMultiplayerSession',
    gameSessionSeatsQuery.name,
    myGameControls.name,
    myLessonCompletions.name,
  ],
};

export function createGameSessionSub(games: readonly RegisteredGame[]) {
  return defineSub({
    ...GAME_SESSION_PARTS,
    turnGames: games,
    accountPrivacy: gameSessionPrivacy(async () => createTurnGames(games)),
    mutations: async () => [
      ...MULTIPLAYER_MUTATIONS,
      noteGameSessionSeatsMutation,
      saveGameControl,
      completeGameLesson,
      resetGameLessonProgress,
    ],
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
<<<<<<< HEAD
||||||| parent of 5442bc49a1 (Enable live chess premoves, accessible marks and synced board and sound controls)
        withServerTurnGames(noteGameSessionSeatsMutation, loadTurnGames),
=======
        withServerTurnGames(noteGameSessionSeatsMutation, loadTurnGames),
        saveGameControl,
>>>>>>> 5442bc49a1 (Enable live chess premoves, accessible marks and synced board and sound controls)
        completeGameLesson,
        resetGameLessonProgress,
      ];
    },
  });
}
