export const DEFAULT_LOCAL_PREVIEW_API_ORIGIN =
  'http://localhost:8788' as const;

export function loopbackHttpOrigin(input: string): string | null {
  const url = URL.parse(input);
  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:'))
    return null;
  if (url.username || url.password) return null;
  return url.hostname === 'localhost' ||
    url.hostname === '127.0.0.1' ||
    url.hostname === '[::1]'
    ? url.origin
    : null;
}

export function loopbackBrowserOrigin(): string | null {
  if (typeof window === 'undefined') return null;
  return loopbackHttpOrigin(window.location.origin);
}
