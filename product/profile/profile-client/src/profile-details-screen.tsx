import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { useMyId } from '@product/auth-client/use-current-user';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';
import {
  type ProfileDetailsDraft,
  ProfileDetailsScreenView,
} from './profile-details-screen-view';
import { useLeaveProfileEditor } from './use-leave-profile-editor';
import {
  useOwnPrivacySettings,
  useOwnProfileDetails,
} from './use-social-profile';

function useProfileDetailsDraft() {
  const { details, saveDetails, isLoading, isSaving } = useOwnProfileDetails();
  const [edits, setEdits] = createSignal<Partial<ProfileDetailsDraft>>({});
  const draft = createMemo<ProfileDetailsDraft>(() => {
    const d = details();
    return {
      city: d.city ?? '',
      region: d.region ?? '',
      country: d.country ?? '',
      playStyle: d.playStyle ?? '',
      ...edits(),
      deviceLocation:
        d.latitudeMicros === null && d.longitudeMicros === null
          ? null
          : (edits().deviceLocation ?? 'saved'),
    };
  });
  const patch = (change: Partial<ProfileDetailsDraft>) => {
    setEdits((prev) => ({ ...prev, ...change }));
  };
  const save = () => {
    if (isLoading()) throw new Error('Profile details have not loaded');
    const d = draft();
    return saveDetails({
      city: d.city || null,
      region: d.region || null,
      country: d.country || null,
      timezone: details().timezone,
      playStyle: d.playStyle || null,
      ...(d.deviceLocation === 'remove'
        ? { latitudeMicros: null, longitudeMicros: null }
        : {}),
    });
  };
  return { draft, patch, save, isLoading, isSaving };
}

/** Keep unsaved edits scoped to the account that opened the form. */
export function ProfileDetailsScreen(): JSX.Element {
  const owner = useMyId();
  return (
    <Show when={owner()} keyed>
      {(_accountId) => <ProfileDetailsEditor />}
    </Show>
  );
}

function ProfileDetailsEditor(): JSX.Element {
  const state = useProfileDetailsDraft();
  const router = useRouter();
  const leave = useLeaveProfileEditor();
  const privacy = useOwnPrivacySettings();
  return (
    <ProfileDetailsScreenView
      draft={state.draft()}
      loading={state.isLoading() || privacy.isLoading()}
      saving={state.isSaving()}
      privacy={privacy.isLoading() ? undefined : privacy.settings()}
      onOpenPrivacy={() => router.push('/profile/social-privacy')}
      onPatch={state.patch}
      onSave={state.save}
      onCancel={leave}
    />
  );
}
