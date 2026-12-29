import type { Mutation } from '@platform/sync-engine-shared/mutations-types';
import { concernsOnlyOwner } from '@platform/sync-engine-shared/owner-changes';
import {
  type MutationRegistrySource,
  resolveMutationRegistry,
} from './framework-options';
import { retainsLocalRowsOnRejection } from './mutation-upload-queue';

export function mutationTraits(source: MutationRegistrySource) {
  const judge =
    (holds: (mutation: Mutation<unknown> | undefined) => boolean) =>
    async (name: string): Promise<boolean> =>
      holds((await resolveMutationRegistry(source))[name]);
  return {
    requiresOnline: judge((mutation) => mutation?.requiresOnline === true),
    retainsLocalRows: judge(retainsLocalRowsOnRejection),
    staysWithOwner: judge(concernsOnlyOwner),
  };
}
