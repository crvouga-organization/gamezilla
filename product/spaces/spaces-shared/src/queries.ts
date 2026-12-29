import { mySpaceUsers } from './my-space-users-query';
import { mySpaces } from './my-spaces-query';
import {
  onlineSpaceHosts,
  openSpaceSessions,
} from './open-space-sessions-query';
import { recommendedSpaces } from './recommended-spaces-query';
import { spaceByLink } from './space-by-link-query';
import { spaceTheme } from './space-theme-query';

export const SPACE_QUERIES = [
  mySpaces,
  mySpaceUsers,
  onlineSpaceHosts,
  openSpaceSessions,
  spaceByLink,
  spaceTheme,
  recommendedSpaces,
] as const;
