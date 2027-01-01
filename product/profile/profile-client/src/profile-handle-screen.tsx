import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { claimUsernameMutation } from '@product/profile-shared/claim-username-mutation';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import {
  ProfileHandleScreenView,
  type UsernameRefusal,
} from './profile-handle-screen-view';
import { useMyProfileId } from './public-use-my-profile-id';
import { useProfileRow } from './public-use-profile-row';
import { useLeaveProfileEditor } from './use-leave-profile-editor';
import { useStandInName } from './use-stand-in-name';
import { useUsernameFormChange } from './use-username-change';

/** `/profile/handle`: wires `ProfileHandleScreenView` to the claim-username mutation. */
export function ProfileHandleScreen(): JSX.Element {
  const leave = useLeaveProfileEditor();
  const engine = useSyncEngine();
  const profileId = useMyProfileId();
  const { row } = useProfileRow(profileId);
  const [draft, setDraft] = createSignal<string>();
  const value = () => {
    const saved = row()?.username;
    return draft() ?? (typeof saved === 'string' ? saved : '');
  };
  const [submittedId, setSubmittedId] = createSignal<string | null>();
  let revision = 0;
  const standInName = useStandInName(row);
  const { change: usernameChange, acknowledgeRefusal } =
    useUsernameFormChange(submittedId);
  const mutationClient = useMutationClient();
  const [lastError, setLastError] = createSignal<UsernameRefusal | null>(null);

  const save = async (): Promise<UsernameRefusal | null> => {
    const attempt = ++revision;
    acknowledgeRefusal();
    setSubmittedId(null);
    setLastError(null);
    const result = await mutationClient.mutate(claimUsernameMutation, {
      username: value(),
    });
    if (attempt !== revision) return null;
    if (result.ok) {
      setSubmittedId(result.mutationId);
      return null;
    }
    const refusal = result.failures[0] ?? { code: '' };
    setLastError(refusal);
    return refusal;
  };

  const edit = (next: string) => {
    revision++;
    acknowledgeRefusal();
    setDraft(next);
    setSubmittedId(null);
    setLastError(null);
  };

  return (
    <ProfileHandleScreenView
      value={value()}
      standInName={standInName()}
      saveError={lastError()}
      canSave={profileId() !== null}
      onCheckProfile={() => engine.refreshQueries()}
      usernameChange={usernameChange()}
      onValueChange={edit}
      onSave={save}
      onCancel={leave}
    />
  );
}
