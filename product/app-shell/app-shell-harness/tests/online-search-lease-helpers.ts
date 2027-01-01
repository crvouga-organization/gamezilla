import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { online, tap, waiting } from './quick-match-helpers';
export const CONNECT_FOUR = 'connect-four/5+0';

export async function startSearch(s: OpenHarness) {
  await online(s);
  await s.apply(tap, 'browse-game-connect-four');
  return waiting(s, CONNECT_FOUR);
}
