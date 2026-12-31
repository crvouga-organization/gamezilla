import { sameDinosaurLook } from '@platform/dinosaur-pet-client/catalog';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { useNavigationState } from '@platform/ui-semantic-client/semantic-navigation';
import { useModeration } from '@product/moderation-client/moderation-context';
import { FIRST_PET } from '@product/permissions-shared/dinosaur';
import {
  type ProfilePet,
  petName,
} from '@product/profile-shared/profile-appearance';
import { createMemo, createSignal } from 'solid-js';
import type { AvatarEditorScreenViewProps } from './avatar-editor-screen-view';
import { useAvatarEditorNavigation } from './use-leave-profile-editor';
import {
  useOwnProfileAppearance,
  useSaveProfileAppearance,
} from './use-profile-appearance';

function usePetNameError() {
  const { t } = useLingui();
  const moderation = useModeration();
  return (name: string) => {
    const parsed = petName.safeParse(name);
    if (!parsed.success)
      return t`Start with a letter or number and use up to 20 characters.`;
    if (!moderation().checkWrite('username', parsed.data).allowed)
      return t`Choose another name for your dinosaur.`;
    return undefined;
  };
}

function samePet(a: ProfilePet, b: ProfilePet): boolean {
  return (
    a.name === b.name &&
    a.shared === b.shared &&
    sameDinosaurLook(a.look, b.look)
  );
}

export function dinosaurHistory(original: () => ProfilePet) {
  const [edits, record] = createSignal<readonly ProfilePet[]>([]);
  const [position, move] = createSignal(0);
  const draft = createMemo(() => edits()[position() - 1] ?? original());
  const changed = createMemo(() => !samePet(draft(), original()));
  const update = (next: ProfilePet) => {
    if (samePet(draft(), next)) return;
    const history = [...edits().slice(0, position()), next].slice(-60);
    record(history);
    move(history.length);
  };
  return {
    draft,
    update,
    changed,
    canUndo: () => position() > 0,
    canRedo: () => position() < edits().length,
    undo: () => move((previous) => Math.max(0, previous - 1)),
    redo: () => move((previous) => Math.min(edits().length, previous + 1)),
    reset: () => update(original()),
    committed: () => {
      record([]);
      move(0);
    },
  };
}

export function useAvatarEditor(): Omit<AvatarEditorScreenViewProps, 'notice'> {
  const appearance = useOwnProfileAppearance();
  const save = useSaveProfileAppearance();
  const source = useNavigationState('from');
  const fromProfile = () => source.value() === 'profile';
  const error = usePetNameError();
  const history = dinosaurHistory(() => appearance.saved().pet ?? FIRST_PET);
  const discard = useAvatarEditorNavigation(history.changed, fromProfile);
  const nameError = () => error(history.draft().name);
  return {
    get status() {
      return appearance.isLoading() ? 'loading' : 'ready';
    },
    get fromProfile() {
      return fromProfile();
    },
    get draft() {
      return history.draft();
    },
    get editable() {
      return appearance.canCustomizePet();
    },
    get canSave() {
      return appearance.canCustomizePet() && history.changed() && !nameError();
    },
    get canReset() {
      return history.changed();
    },
    get nameError() {
      return nameError();
    },
    get canUndo() {
      return history.canUndo();
    },
    get canRedo() {
      return history.canRedo();
    },
    get confirmingDiscard() {
      return discard.confirming();
    },
    onUndo: history.undo,
    onRedo: history.redo,
    onReset: history.reset,
    onDraftChange: history.update,
    onBack: discard.onBack,
    onConfirmDiscard: discard.onConfirmDiscard,
    onKeepEditing: discard.onKeepEditing,
    onSave: async () => {
      const pet = history.draft();
      await save({ pet: { ...pet, name: pet.name.trim() } });
      history.committed();
    },
  };
}
