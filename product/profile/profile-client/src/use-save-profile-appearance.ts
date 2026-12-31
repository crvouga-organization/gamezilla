import { deferredModule } from '@platform/async-client/deferred-component';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import type { UpdateProfileAppearanceInput } from '@product/profile-shared/update-profile-appearance-mutation';

const APPEARANCE_WRITE = deferredModule(
  () => import('@product/profile-shared/update-profile-appearance-mutation')
);

export function useSaveProfileAppearance() {
  const mutations = useMutationClient();
  return async (change: UpdateProfileAppearanceInput) => {
    const { updateProfileAppearanceMutation } = await APPEARANCE_WRITE.load();
    const result = await mutations.mutate(
      updateProfileAppearanceMutation,
      change
    );
    if (!result.ok) throw new Error(result.failures[0]?.message);
  };
}
