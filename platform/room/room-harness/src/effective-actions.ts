import type { CatalogAction } from '@platform/test-runtime-shared/effect';
import type { RoomHarness } from './harness';
import { LIBRARY_ACTIONS, serverKill } from './room-actions';

export { serverKill };
export const EFFECTIVE_ACTIONS: readonly CatalogAction<RoomHarness>[] = [
  ...LIBRARY_ACTIONS,
  serverKill,
];
