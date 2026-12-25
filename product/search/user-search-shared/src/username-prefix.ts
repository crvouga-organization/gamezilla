import { normalizeSearchQuery } from './user-search-match';

export function usernamePrefix(query: string): string {
  return `${escapeLikePattern(query.trim().toLowerCase())}%`;
}

const ALNUM_ORDER = '0123456789abcdefghijklmnopqrstuvwxyz';

export function escapeLikePattern(raw: string): string {
  return raw.replace(/[!%_]/g, '!$&');
}

function nextAlnumUpperBound(prefix: string): string | null {
  for (let i = prefix.length - 1; i >= 0; i -= 1) {
    const idx = ALNUM_ORDER.indexOf(prefix.charAt(i));
    if (idx >= 0 && idx < ALNUM_ORDER.length - 1) {
      return `${prefix.slice(0, i)}${ALNUM_ORDER.charAt(idx + 1)}`;
    }
  }
  return null;
}

export function usernamePrefixBounds(
  query: string
): { readonly lower: string; readonly upper: string | null } | null {
  const match = /^[0-9a-z]+/.exec(normalizeSearchQuery(query));
  if (match === null) return null;
  const lower = match[0];
  return { lower, upper: nextAlnumUpperBound(lower) };
}
