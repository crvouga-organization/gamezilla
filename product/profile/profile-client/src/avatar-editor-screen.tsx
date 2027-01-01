import { useMyId } from '@product/auth-client/use-current-user';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { AvatarEditorScreenView } from './avatar-editor-screen-view';
import { AvatarRefusedChangeNotice } from './profile-refusal';
import { useAvatarEditor } from './use-avatar-editor';

export function AvatarEditorScreen(): JSX.Element {
  const owner = useMyId();
  return (
    <Show when={owner()} keyed>
      {(_accountId) => <AvatarEditor />}
    </Show>
  );
}

function AvatarEditor(): JSX.Element {
  const editor = useAvatarEditor();
  return (
    <AvatarEditorScreenView
      status={editor.status}
      fromProfile={editor.fromProfile}
      editable={editor.editable}
      confirmingDiscard={editor.confirmingDiscard}
      onBack={editor.onBack}
      onConfirmDiscard={editor.onConfirmDiscard}
      onKeepEditing={editor.onKeepEditing}
      onSave={editor.onSave}
      draft={editor.draft}
      onDraftChange={editor.onDraftChange}
      onUndo={editor.onUndo}
      onRedo={editor.onRedo}
      onReset={editor.onReset}
      canUndo={editor.canUndo}
      canReset={editor.canReset}
      canRedo={editor.canRedo}
      canSave={editor.canSave}
      nameError={editor.nameError}
      notice={<AvatarRefusedChangeNotice />}
    />
  );
}
