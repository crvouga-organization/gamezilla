import {
  compactId128,
  sha256Hex,
} from '@platform/sync-engine-shared/canonical';

export const GAME_PLATFORM_NAMESPACE = 'chess'; // @durable-name

export function matchIdForSearch(searchId: string): string {
  return `match-${sha256Hex(searchId).slice(0, 32)}`;
}

export function rematchIdForGame(gameId: string): string {
  return `rematch:${gameId}`;
}

export function commandReceiptId(ownerId: string, requestId: string): string {
  return compactId128(JSON.stringify([ownerId, requestId]));
}
