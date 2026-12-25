import { sha256Hex } from '@pkgs/sync-engine-shared-ts/canonical';

export const GAME_PLATFORM_NAMESPACE = 'chess'; // @durable-name

export function matchIdForSearch(searchId: string): string {
  return `match-${sha256Hex(searchId).slice(0, 32)}`;
}

export function rematchIdForGame(gameId: string): string {
  return `rematch:${gameId}`;
}
