// @io-wall-ok clock random
import { randomBytes } from 'node:crypto';
export const token = () => randomBytes(32).toString('hex');
export function session(ttl = 30 * 60 * 1000, now: () => number = Date.now) {
  const expires = now() + ttl;
  const cookie = 'setup=' + token();
  const result: { outcome?: number; download?: Blob | undefined } = {};
  const links: Record<string, string> = {};
  const state = {
    ttl,
    cookie,
    entry: '/open/' + token(),
    path: '/s/' + token().slice(0, 24),
    claimed: false,
    busy: false,
    csrf: token(),
    message: '',
    failed: false,
    links,
    ...result,
    expired: () => now() >= expires,
    authorized: (value: string | null): boolean =>
      state.claimed && Boolean(value?.split(/;\s*/).includes(cookie)),
  };
  return state;
}
