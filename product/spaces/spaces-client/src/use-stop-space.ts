import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useHostingInvite } from '@product/app-module-client/hosting-invite-slot';
import { stopSpaceMutation } from '@product/spaces-shared/stop-space-mutation';

export function useStopSpace() {
  const mutationClient = useMutationClient();
  const invite = useHostingInvite();
  return async (spaceId: string) => {
    const result = await mutationClient.mutate(stopSpaceMutation, { spaceId });
    if (!result.ok) throw new Error(result.failures[0]?.message);
    invite.clear();
  };
}
