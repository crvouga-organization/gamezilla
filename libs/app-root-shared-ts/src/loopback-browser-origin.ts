export function loopbackBrowserOrigin(): string | null {
  if (typeof window === 'undefined') return null;
  const origin = new URL(window.location.origin);
  if (
    origin.hostname !== 'localhost' &&
    origin.hostname !== '127.0.0.1' &&
    origin.hostname !== '[::1]'
  ) {
    return null;
  }
  return origin.origin;
}
