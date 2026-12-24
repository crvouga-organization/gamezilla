import type { MutationRegistry } from '@platform/sync-engine-shared/mutations-types';

import { APP } from './app-subs';

export const loadAppMutations = (): Promise<MutationRegistry> =>
  APP.mutations();
