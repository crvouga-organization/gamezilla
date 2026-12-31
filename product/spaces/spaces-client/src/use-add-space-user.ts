import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { addSpaceUserMutation } from '@product/spaces-shared/add-space-user-mutation';
import { usePromoteSoloSpace } from './local-solo-spaces';

export function useAddSpaceUser() {
  const mutationClient = useMutationClient();
  const promote = usePromoteSoloSpace();
  return async (spaceId: string, userId: string) => {
    await promote(spaceId, 'add-person');
    const result = await mutationClient.mutate(addSpaceUserMutation, {
      spaceId,
      userId,
    });
    if (!result.ok) throw new Error(result.failures[0]?.message);
  };
}
