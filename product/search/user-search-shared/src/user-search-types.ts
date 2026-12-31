import type { Written } from '@platform/text-safety-shared/written';
import type { PlayStyle } from '@product/profile-shared/social-types';

export type UserSearchResult = {
  readonly userId: string;
  readonly username: Written<'username'>;
  readonly avatarConfig: string | null;
  readonly displayName?: string | null | undefined;
  readonly locationLabel?: Written<'placeName'> | null | undefined;
  readonly playStyle?: PlayStyle | null | undefined;
};

export const USER_SEARCH_MAX_RESULTS = 20;
export const USER_SEARCH_MAX_LENGTH = 64;

const HALF_A_CHARACTER = /[\ud800-\udbff]$/;

export function searchTextOf(typed: string): string {
  return typed
    .trim()
    .slice(0, USER_SEARCH_MAX_LENGTH)
    .replace(HALF_A_CHARACTER, '');
}

export const USER_SEARCH_DEBOUNCE_MS = 300;
export const USER_SEARCH_RATE_LIMIT = 30;
export const USER_SEARCH_RATE_WINDOW_MS = 60 * 1000;
