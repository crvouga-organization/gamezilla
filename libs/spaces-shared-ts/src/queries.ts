import { mySpaceUsers } from './my-space-users-query';
import { mySpaces } from './my-spaces-query';
import { onlineSpaceHosts } from './online-space-hosts-query';
import { openSpaceSessions } from './open-space-sessions-query';
import { recommendedSpaces } from './recommended-spaces-query';
import { spaceByLink } from './space-by-link-query';

export const SPACE_QUERIES = [
  mySpaces,
  mySpaceUsers,
  onlineSpaceHosts,
  openSpaceSessions,
  spaceByLink,
  recommendedSpaces,
] as const;
