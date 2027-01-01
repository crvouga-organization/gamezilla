import { ACCOUNT_PRIVACY_SUB } from '@product/account-privacy-shared/sub';
import { CLIENT_CONFIG_SUB } from '@product/app-config-shared/sub';
import { AUTH_SUB } from '@product/auth-shared/sub';
import { BILLING_SUB } from '@product/billing-shared/sub';
import { FEEDBACK_SUB } from '@product/feedback-shared/sub';
import { FRIENDS_SUB } from '@product/friends-shared/sub';
import { NOTIFICATIONS_SUB } from '@product/notifications-shared/sub';
import { OBSERVATORY_SUB } from '@product/observatory-shared/sub';
import { PERMISSIONS_SUB } from '@product/permissions-shared/sub';
import { PROFILE_SUB } from '@product/profile-shared/sub';
import { SPACES_SUB } from '@product/spaces-shared/sub';

export const CORE_SUBS = {
  auth: AUTH_SUB,
  'account-privacy': ACCOUNT_PRIVACY_SUB,
  profile: PROFILE_SUB,
  'client-config': CLIENT_CONFIG_SUB,
  spaces: SPACES_SUB,
  friends: FRIENDS_SUB,
  notifications: NOTIFICATIONS_SUB,
  billing: BILLING_SUB,
  permissions: PERMISSIONS_SUB,
  observatory: OBSERVATORY_SUB,
  feedback: FEEDBACK_SUB,
};
