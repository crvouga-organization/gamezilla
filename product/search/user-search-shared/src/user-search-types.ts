import type { PlayStyle } from '@product/profile-shared/social-types';
import type { Written } from '@platform/text-safety-shared/written';

export type UserSearchResult = {
  readonly userId: string;
  readonly username: Written<'username'>;
  readonly avatarConfig: string | null;
  readonly displayName?: string | null | undefined;
  readonly locationLabel?: Written<'placeName'> | null | undefined;
  readonly playStyle?: PlayStyle | null | undefined;
};

export const USER_SEARCH_MAX_RESULTS = 20;

export const USER_SEARCH_DEBOUNCE_MS = 300;
export const USER_SEARCH_RATE_LIMIT = 30;
export const USER_SEARCH_RATE_WINDOW_MS = 60 * 1000;
