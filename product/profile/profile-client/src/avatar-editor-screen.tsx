import type { JSX } from '@solidjs/web';
import { AvatarEditorScreenView } from './avatar-editor-screen-view';
import { AvatarRefusedChangeNotice } from './avatar-refused-change-notice';
import { useAvatarEditor } from './use-avatar-editor';

/** `/profile/avatar`: wires `AvatarEditorScreenView` to the saved avatar. */
export function AvatarEditorScreen(): JSX.Element {
  const editor = useAvatarEditor();
  return (
    <AvatarEditorScreenView
      fromProfile={editor.fromProfile}
      status={editor.status}
      draft={editor.draft}
      seedFallback={editor.seedFallback}
      canSave={editor.canSave}
      confirmingDiscard={editor.confirmingDiscard}
      onDraftChange={editor.onDraftChange}
      onRandomizeSeed={editor.onRandomizeSeed}
      onCopySeed={editor.onCopySeed}
      onBack={editor.onBack}
      onConfirmDiscard={editor.onConfirmDiscard}
      onKeepEditing={editor.onKeepEditing}
      onSave={editor.onSave}
      notice={<AvatarRefusedChangeNotice />}
    />
  );
}
