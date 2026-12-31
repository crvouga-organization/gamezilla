import { useLingui } from '@platform/lingui-solid-client/macro';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useOutcome } from '@platform/ui-semantic-client/semantic-action';
import { useNavigationState } from '@platform/ui-semantic-client/semantic-navigation';
import { useRandom } from '@platform/uuid-client/solid';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import { useDeviceId } from '@product/auth-client/use-device-id';
import {
  AvatarSeedGenerator,
  createDefaultAvatarConfig,
  parseAvatarConfig,
  resolveAvatarSeed,
  serializeAvatarConfig,
} from '@product/profile-shared/avatar-config';
import { patchAvatarMutation } from '@product/profile-shared/patch-avatar-mutation';
import { type Accessor, createMemo } from 'solid-js';
import { createAvatarDraft } from './avatar-draft';
import { editableAvatar } from './avatar-editor-fields';
import type { AvatarEditorScreenViewProps } from './avatar-editor-screen-view';
import { useProfileRefusal } from './profile-refusal';
import { useMyProfileId } from './public-use-my-profile-id';
import { useProfileRow } from './public-use-profile-row';
import { useAvatarEditorNavigation } from './use-leave-profile-editor';

function usePersistedConfig() {
  const profileId = useMyProfileId();
  const deviceId = useDeviceId();
  const { row, isLoading } = useProfileRow(profileId);
  const needsRow = createMemo(() => {
    const id = profileId();
    return id !== null && id.length > 0;
  });
  const ready = createMemo(() => !needsRow() || !isLoading());
  const persisted = createMemo(() => {
    const parsed = parseAvatarConfig(row()?.avatar_config ?? null);
    if (parsed !== null) return editableAvatar(parsed);
    const id = profileId() ?? deviceId();
    return createDefaultAvatarConfig(id ?? '');
  });
  const seedFallback = createMemo(() => profileId() ?? deviceId() ?? '');
  return { seedFallback, profileId, persisted, ready };
}

function useSeedCopy(seed: Accessor<string>) {
  const env = useOptionalClientEnv();
  const report = useOutcome();
  const { t } = useLingui();
  return () => {
    void (env?.clipboard.writeText(seed()) ?? Promise.resolve()).then(
      () => report({ result: 'completed', message: t`Seed copied` }),
      () => report({ result: 'failed', message: t`Couldn't copy the seed` })
    );
  };
}

export function useAvatarEditor(): Omit<AvatarEditorScreenViewProps, 'notice'> {
  const { seedFallback, profileId, persisted, ready } = usePersistedConfig();
  const mutationClient = useMutationClient();
  const refused = useProfileRefusal();
  const { draft, setDraft, dirty, save } = createAvatarDraft({
    persisted,
    ready,
    async write(config) {
      const result = await mutationClient.mutate(patchAvatarMutation, {
        avatarConfig: serializeAvatarConfig(config),
      });
      if (!result.ok) throw refused(result.failures[0]);
    },
  });
  const effectiveSeed = createMemo(() =>
    resolveAvatarSeed(draft(), seedFallback())
  );
  const random = useRandom();
  const source = useNavigationState('from');
  const fromProfile = () => source.value() === 'profile';
  const discard = useAvatarEditorNavigation(dirty, fromProfile);
  const seedCopy = useSeedCopy(effectiveSeed);
  return {
    get fromProfile() {
      return fromProfile();
    },
    get status() {
      return ready() ? 'ready' : 'loading';
    },
    get draft() {
      return draft();
    },
    get seedFallback() {
      return seedFallback();
    },
    get canSave() {
      return dirty() && profileId() !== null;
    },
    get confirmingDiscard() {
      return discard.confirming();
    },
    onDraftChange: setDraft,
    onRandomizeSeed: () =>
      setDraft((d) => ({
        ...d,
        seed: new AvatarSeedGenerator(random).generate(),
      })),
    onCopySeed: seedCopy,
    onBack: discard.onBack,
    onConfirmDiscard: discard.onConfirmDiscard,
    onKeepEditing: discard.onKeepEditing,
    onSave: async () => {
      if (profileId() !== null) await save();
    },
  };
}
