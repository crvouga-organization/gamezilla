import type { Mutation } from '@platform/sync-engine-shared/mutations-types';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import { defineSub } from '@product/app-module-shared/manifest';
import {
  gameSessionPrivacy,
  preloadMultiplayerAccountPrivacy,
} from './account-privacy';
import { noteGameSessionSeatsMutation } from './game-session-seats';
import {
  completeGameLesson,
  resetGameLessonProgress,
} from './lesson-completions';
import { GAME_SESSION_PARTS } from './sub';

async function loadMultiplayerMutations(): Promise<
  readonly Mutation<unknown>[]
> {
  const [{ MULTIPLAYER_MUTATIONS }] = await Promise.all([
    import('@product/game-matchmaking-shared/multiplayer-mutations'),
    preloadMultiplayerAccountPrivacy(),
  ]);
  return MULTIPLAYER_MUTATIONS;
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
      const multiplayerMutations = await loadMultiplayerMutations();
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
