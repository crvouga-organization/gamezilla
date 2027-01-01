import { ACCOUNT_PRIVACY_TABLES } from '@product/account-privacy-shared/tables';
import { CLIENT_CONFIG_TABLES } from '@product/app-config-shared/tables';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { FEEDBACK_TABLES } from '@product/feedback-shared/tables';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { PUZZLE_TABLES } from '@product/game-puzzle-shared/puzzle-tables';
import {
  finishedSessions,
  GAME_SESSION_SEATS_TABLES,
  lessonCompletions,
} from '@product/game-session-app-module-shared/tables';
import { NOTIFICATIONS_TABLES } from '@product/notifications-shared/tables';
import { OBSERVATORY_TABLES } from '@product/observatory-shared/tables';
import { PERMISSIONS_TABLES } from '@product/permissions-shared/tables';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import { catalogueLoadTable } from '@product/puzzle-import-shared/catalogue-load-table';
import { SPACES_TABLES } from '@product/spaces-shared/tables';

export const BOOT_TABLES = {
  auth: AUTH_TABLES,
  accountPrivacy: ACCOUNT_PRIVACY_TABLES,
  profile: PROFILE_TABLES,
  clientConfig: CLIENT_CONFIG_TABLES,
  spaces: SPACES_TABLES,
  friends: FRIENDS_TABLES,
  notifications: NOTIFICATIONS_TABLES,
  gamePuzzle: PUZZLE_TABLES,
  puzzleCatalogue: [catalogueLoadTable],
  gameSession: [
    ...MULTIPLAYER_TABLES,
    ...GAME_SESSION_SEATS_TABLES,
    finishedSessions,
    lessonCompletions,
  ],
  billing: BILLING_TABLES,
  permissions: PERMISSIONS_TABLES,
  observatory: OBSERVATORY_TABLES,
  feedback: FEEDBACK_TABLES,
};
