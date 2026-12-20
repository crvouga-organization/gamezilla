import { useMyId } from '@libs/auth-client-ts/use-current-user';
import type { ContentAttempt } from '@libs/game-puzzle-shared-ts/attempt-types';
import { BUNDLED_OWNER_ID } from '@libs/game-puzzle-shared-ts/bundled-content';
import { useContentLibraryState } from '@libs/puzzle-draft-client-ts/library-context';
import { ReportContent } from '@libs/spaces-client-ts/report-content';
import { createMemo, Show } from 'solid-js';

export function ReportEdition(props: { revisionId: string }) {
  const me = useMyId();
  const data = useContentLibraryState();
  const owner = createMemo(() => {
    const library = data.content();
    const edition = library.revisions.find(
      (row) => row.id === props.revisionId
    );
    if (!edition || edition.deleted_at !== null) return undefined;
    if (edition.owner_id === me() || edition.owner_id === BUNDLED_OWNER_ID)
      return undefined;
    const doc = library.documents.find((row) => row.id === edition.document_id);
    if (doc?.status !== 'published' || doc.deleted_at !== null)
      return undefined;
    if (
      doc.published_revision_id !== edition.id ||
      doc.owner_id !== edition.owner_id
    )
      return undefined;
    return doc.owner_id;
  });
  return (
    <Show when={owner()}>
      {(id) => (
        <ReportContent
          ownerId={id()}
          target={{ kind: 'puzzle', contentId: props.revisionId }}
        />
      )}
    </Show>
  );
}

export function AttemptReport(props: { attempt: ContentAttempt }) {
  return (
    <Show when={props.attempt.mode !== 'playtest'}>
      <ReportEdition revisionId={props.attempt.source_id} />
    </Show>
  );
}
