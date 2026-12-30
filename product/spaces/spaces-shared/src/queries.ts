import { mySpaceUsers } from './my-space-users-query';
import { mySpaces } from './my-spaces-query';
import {
  onlineSpaceHosts,
  openSpaceSessions,
} from './open-space-sessions-query';
import { recommendedSpaces } from './recommended-spaces-query';
import { spaceByLink, spaceTheme } from './space-queries';

export const SPACE_QUERIES = [
  mySpaces,
  mySpaceUsers,
  onlineSpaceHosts,
  openSpaceSessions,
  spaceByLink,
  spaceTheme,
  recommendedSpaces,
] as const;
