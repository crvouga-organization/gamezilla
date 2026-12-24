import { escapeLikePattern } from './user-search-match';

export function usernamePrefix(query: string): string {
  return `${escapeLikePattern(query.trim().toLowerCase())}%`;
}
