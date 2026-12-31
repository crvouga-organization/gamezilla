import { useLingui } from '@platform/lingui-solid-client/macro';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import { addSpaceUserMutation } from '@product/spaces-shared/add-space-user-mutation';
import { usePromoteSoloSpace } from './local-solo-spaces';

type Refusal = {
  readonly code?: string | undefined;
  readonly message?: string | undefined;
};

function useAdditionRefusal(): (refusal: Refusal | undefined) => Error {
  const { t } = useLingui();
  return (refusal) => {
    switch (refusal?.code) {
      case 'not_granted':
      case 'restricted':
        return explained(t`They may limit who can invite them to spaces.`);
      case 'SPACE_PERMISSION_DENIED':
        return explained(t`Only the host can add people to this space.`);
      case 'SPACE_NOT_FOUND':
        return explained(t`This space isn't open any more.`);
      default:
        return new Error(refusal?.message);
    }
  };
}

export function useAddSpaceUser() {
  const mutationClient = useMutationClient();
  const promote = usePromoteSoloSpace();
  const refused = useAdditionRefusal();
  return async (spaceId: string, userId: string) => {
    await promote(spaceId, 'add-person');
    const result = await mutationClient.mutate(addSpaceUserMutation, {
      spaceId,
      userId,
    });
    if (!result.ok) throw refused(result.failures[0]);
  };
}
