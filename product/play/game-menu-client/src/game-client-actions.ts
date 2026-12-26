import type {
  GameClientAction,
  GameQuickActionKind,
} from '@product/spaces-shared/game';
import type { GameClient } from './game-client';
import { SHARED_GAME_SCREEN } from './shared-game-screens';

function actionEntries(
  game: GameClient
): readonly { readonly kind: GameQuickActionKind; readonly screen: string }[] {
  const capabilities = game.shared.registration?.capabilities;
  return [
    ...(game.puzzleFeed === undefined
      ? []
      : [
          {
            kind: 'puzzle-feed' as const,
            screen: SHARED_GAME_SCREEN.puzzleFeedHome,
          },
        ]),
    ...(capabilities?.matchmaking === undefined
      ? []
      : [
          {
            kind: 'matchmaking' as const,
            screen: SHARED_GAME_SCREEN.matchmakingHome,
          },
        ]),
    ...(game.puzzlePacks === undefined
      ? []
      : [
          {
            kind: 'puzzle-packs' as const,
            screen: SHARED_GAME_SCREEN.puzzlePacksHome,
          },
          {
            kind: 'puzzle-build' as const,
            screen: SHARED_GAME_SCREEN.puzzleBuildHome,
          },
        ]),
    ...(capabilities?.['vs-human'] === undefined
      ? []
      : [{ kind: 'vs-human' as const, screen: SHARED_GAME_SCREEN.vsHuman }]),
    ...(capabilities?.['vs-bot'] === undefined
      ? []
      : [{ kind: 'vs-bot' as const, screen: SHARED_GAME_SCREEN.vsBot }]),
    ...(game.lesson === undefined
      ? []
      : [{ kind: 'learn' as const, screen: SHARED_GAME_SCREEN.classroom }]),
  ];
}

export function buildGameClientActions(
  game: GameClient
): readonly GameClientAction[] {
  const featured = new Set(game.quickActions ?? []);
  return actionEntries(game).map((entry) => ({
    ...entry,
    ...(featured.has(entry.kind) && { featured: true }),
    ...(entry.kind === 'vs-bot' &&
      game.shared.registration?.rules.setup !== undefined && {
        requiresConnection: true,
      }),
  }));
}

export function assertQuickActions(game: GameClient): void {
  if (game.quickActions === undefined) return;
  const offered = new Set(actionEntries(game).map((entry) => entry.kind));
  for (const kind of game.quickActions) {
    if (!offered.has(kind))
      throw new Error(
        `${game.shared.id}: quickActions includes "${kind}" which this game does not offer`
      );
  }
}
