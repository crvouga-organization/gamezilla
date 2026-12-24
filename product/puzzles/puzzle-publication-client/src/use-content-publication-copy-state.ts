import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useMutationFeedback } from '@platform/sync-engine-client/use-mutation-feedback';
import { useContentLibraryState } from '@product/puzzle-draft-client/library-context';
import { contentPublicationCopyState } from './content-publication-copy-state';
import type { ContentPublicationProps } from './use-content-publication';

export function useContentPublicationCopyState(props: ContentPublicationProps) {
  const library = useContentLibraryState();
  const engine = useSyncEngine();
  const feedback = useMutationFeedback('publishPuzzleContent', () => ({
    documentId: props.document.id,
    draftId: props.writer.draftId(),
  }));
  return () =>
    contentPublicationCopyState({
      document: props.document,
      draftId: props.writer.draftId(),
      dirty: props.writer.dirty(),
      feedback: library.isLoading() ? undefined : feedback(),
      revisions: library.content().revisions,
      online: engine.status().online,
    });
}
