import type { ContentDocument } from '@product/game-puzzle-shared/content-types';
import { useContentText } from '@product/moderation-client/use-content-text';
import { usePuzzlePacksLibraryState } from '@product/puzzle-draft-client/puzzle-packs-library-context';
import type { ContentAuthorWorkspace } from '@product/puzzle-draft-client/use-content-author-workspace';
import type { ContentAuthorPublication } from '@product/puzzle-publication-client/author-publication';
import type { JSX } from '@solidjs/web';
import { ContentCopyConfirm } from './content-author-copies-list';
import { ContentWithdrawConfirm } from './content-withdraw';

/**
 * The builder's confirmation dialogs, owned by its shell so each survives
 * the small screen under it changing: withdrawing the publication,
 * continuing from another kept copy.
 */
export function ContentAuthorConfirms(props: {
  document: ContentDocument;
  workspace: ContentAuthorWorkspace;
  disabled: boolean;
  publication: ContentAuthorPublication;
}): JSX.Element {
  const data = usePuzzlePacksLibraryState();
  const text = useContentText();
  const publishedTitle = () => {
    if (!props.workspace.withdrawing()) return '';
    const edition = data
      .content()
      .revisions.find(
        (entry) =>
          entry.id === props.document.published_revision_id &&
          entry.document_id === props.document.id &&
          entry.deleted_at === null
      );
    return text.title(edition);
  };
  return (
    <>
      <ContentWithdrawConfirm
        visible={props.workspace.withdrawing()}
        title={publishedTitle()}
        onClose={() => props.workspace.setWithdrawing(false)}
        onWithdraw={props.publication.withdraw}
      />
      <ContentCopyConfirm
        visible={props.workspace.copyChoice.visible()}
        title={props.workspace.copyChoice.title()}
        disabled={props.disabled || props.workspace.writer.dirty()}
        onClose={props.workspace.copyChoice.close}
        onChoose={props.workspace.copyChoice.choose}
      />
    </>
  );
}
