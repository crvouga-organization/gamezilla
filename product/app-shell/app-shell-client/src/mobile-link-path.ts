import { readBoard } from '@product/game-puzzle-client/result-board';
import { isSpaceLinkPath } from '@product/spaces-client/space-link-path';

const SUPPORTED_LINK =
  /^\/(?:(?:chess\/puzzle|profile\/user|daily)\/[^/]+|daily\/[^/]+\/\d+|[a-z][a-z0-9-]*\/multiplayer)$/;

export function isMobileLinkPath(path: string): boolean {
  // A reserved route must not also match the generic /:game/multiplayer path.
  if (path.startsWith('/space/')) return isSpaceLinkPath(path);
  if (path.startsWith('/result/'))
    return readBoard(path.slice('/result/'.length)) !== null;
  return SUPPORTED_LINK.test(path);
}
