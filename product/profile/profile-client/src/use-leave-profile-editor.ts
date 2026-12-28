import { changeDestination } from '@platform/ui-semantic-client/semantic-action';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { useReturn } from '@platform/ui-semantic-client/semantic-page';
import { type Accessor, createSignal } from 'solid-js';

export function useLeaveProfileEditor(): () => void {
  return useReturn('/profile/edit');
}

export type AvatarDestination = '/profile' | '/profile/edit';

export function useAvatarEditorNavigation(
  dirty: Accessor<boolean>,
  fromProfile: Accessor<boolean>
) {
  const router = useRouter();
  const parent = (): AvatarDestination =>
    fromProfile() ? '/profile' : '/profile/edit';
  const [pending, setPending] = createSignal<AvatarDestination>();
  const leave = (destination: AvatarDestination) =>
    changeDestination(
      router,
      destination === parent()
        ? { returnTo: destination }
        : { leaveFor: destination }
    );
  return {
    confirming: () => pending() !== undefined,
    onBack(destination = parent()) {
      if (dirty()) setPending(destination);
      else leave(destination);
    },
    onConfirmDiscard() {
      const destination = pending();
      setPending(undefined);
      if (destination !== undefined) leave(destination);
    },
    onKeepEditing: () => setPending(undefined),
  };
}
