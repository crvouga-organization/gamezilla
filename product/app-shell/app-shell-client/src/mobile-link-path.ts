import { readBoard } from '@product/game-puzzle-client/result-board';
import { PLAY_PATH } from '@product/quick-play-client/quick-play-kind';
import { isSpaceLinkPath } from '@product/spaces-client/space-link-path';
import { GAME_OUTLINES } from './game-outlines';

const SUPPORTED_LINK =
  /^\/(?:(?:chess\/puzzle|profile\/user|daily)\/[^/]+|daily\/[^/]+\/\d+|[a-z][a-z0-9-]*\/multiplayer)$/;

export function isNamedPlayLinkPath(path: string): boolean {
  if (!path.startsWith(PLAY_PATH + '/')) return false;
  const id = path.slice(PLAY_PATH.length + 1);
  return (
    id !== 'multiplayer' &&
    id.length <= 32 &&
    /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id)
  );
}

export function isMobileLinkPath(path: string): boolean {
  if (path === PLAY_PATH) return true;
  if (path.startsWith(PLAY_PATH + '/')) {
    const id = path.slice(PLAY_PATH.length + 1);
    return GAME_OUTLINES.some((game) => game.id === id);
  }
  if (path.startsWith('/space/')) return isSpaceLinkPath(path);
  if (path.startsWith('/result/'))
    return readBoard(path.slice('/result/'.length)) !== null;
  return SUPPORTED_LINK.test(path);
}
