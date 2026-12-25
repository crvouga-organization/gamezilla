import type { ContentRules } from '@platform/sync-engine-shared/mutations-types';

export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 32;

const USERNAME_PATTERN = /^[a-zA-Z0-9_]+$/;

export type UsernameValidationError =
  | 'empty'
  | 'too_short'
  | 'too_long'
  | 'invalid_format'
  | 'blocked';

export function normalizeUsername(raw: string): string {
  return raw.trim();
}

export function validateUsername(
  raw: string,
  rules: ContentRules
): UsernameValidationError | null {
  const username = normalizeUsername(raw);
  if (username.length === 0) return 'empty';
  if (username.length < USERNAME_MIN_LENGTH) return 'too_short';
  if (username.length > USERNAME_MAX_LENGTH) return 'too_long';
  if (!USERNAME_PATTERN.test(username)) return 'invalid_format';
  if (!rules.checkWrite('username', username).allowed) return 'blocked';
  return null;
}
