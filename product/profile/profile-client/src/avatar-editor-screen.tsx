import type { JSX } from '@solidjs/web';
import { AvatarEditorScreenView } from './avatar-editor-screen-view';
import { AvatarRefusedChangeNotice } from './avatar-refused-change-notice';
import { useAvatarEditor } from './use-avatar-editor';

export function AvatarEditorScreen(): JSX.Element {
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
