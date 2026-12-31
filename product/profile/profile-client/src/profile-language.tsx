import { deferredModule } from '@platform/async-client/deferred-component';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import type {
  LanguagePreference,
  LanguageSource,
} from '@product/app-module-client/client';
import { useMyId } from '@product/auth-client/use-current-user';
import { readLanguage } from '@product/profile-shared/saved-language';
import { profileDetailsByOwnerSql } from '@product/profile-shared/social-row-sql';

const appearance = deferredModule(
  () => import('@product/profile-shared/update-profile-appearance-mutation')
);

function useLanguagePreference(): LanguagePreference {
  const id = useMyId();
  const client = useMutationClient();
  const details = createQuery(() => profileDetailsByOwnerSql(id()));
  return {
    choice: () => {
      if (details.isLoading()) return undefined;
      const row = details.rows()[0];
      return row?.['owner_id'] === id()
        ? readLanguage(row?.['languages'])
        : 'device';
    },
    save: async (language) => {
      const { updateProfileAppearanceMutation } = await appearance.load();
      return (
        await client.mutate(updateProfileAppearanceMutation, { language })
      ).ok;
    },
  };
}

const ProfileLanguage: LanguageSource = (props) => {
  const preference = useLanguagePreference();
  return <>{props.children(preference)}</>;
};

export default ProfileLanguage;
