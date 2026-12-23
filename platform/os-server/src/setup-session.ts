// @io-wall-ok clock random
import { randomBytes } from 'node:crypto';
import type { ToolDocument } from '@platform/ui-tools-server/setup';
export const token = () => randomBytes(32).toString('hex');
export function session(ttl = 30 * 60 * 1000, now: () => number = Date.now) {
  const expires = now() + ttl;
  const cookie = 'setup=' + token();
  const result: { outcome?: number; download?: Blob | undefined } = {};
  const initial: { message: ToolDocument } = { message: '' };
  const state = {
    ttl,
    cookie,
    entry: '/open/' + token(),
    path: '/s/' + token().slice(0, 24),
    claimed: false,
    busy: false,
    repeated: false,
    csrf: token(),
    ...initial,
    ...result,
    expired: () => now() >= expires,
    authorized: (value: string | null): boolean =>
      state.claimed && Boolean(value?.split(/;\s*/).includes(cookie)),
  };
  return state;
}
