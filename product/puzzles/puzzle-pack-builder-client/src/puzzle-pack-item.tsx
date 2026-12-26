import { useLingui } from '@platform/lingui-solid-client/macro';
import { workingContentDraft } from '@product/game-puzzle-shared/puzzle-packs-library';
import { useContentText } from '@product/moderation-client/use-content-text';
import { useDecision } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  type ContentGame,
  useContentGame,
} from '@product/puzzle-draft-client/game-context';
import { usePuzzlePacksLibraryState } from '@product/puzzle-draft-client/puzzle-packs-library-context';
import type { JSX } from '@solidjs/web';
import { PuzzlePackItemRow } from './puzzle-pack-editor-view';

function openPackItem(
  game: ContentGame,
  id: string,
  allowed: boolean,
  revisionId: string | undefined
): void {
  if (allowed) {
    game.open({ kind: 'builder', documentId: id });
    return;
  }
  if (revisionId !== undefined)
    game.open({ kind: 'edition', revisionId, packRevisionId: null });
}

export function PuzzlePackItem(props: {
  id: string;
  position: number;
  first: boolean;
  last: boolean;
  disabled: boolean;
  onUp: () => void;
  onDown: () => void;
  onRemove: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const game = useContentGame();
  const data = usePuzzlePacksLibraryState();
  const text = useContentText();
  const document = () =>
    data.content().documents.find((entry) => entry.id === props.id);
  const draft = () => workingContentDraft(data.content(), props.id);
  const revision = () =>
    data
      .content()
      .revisions.find(
        (entry) => entry.id === document()?.published_revision_id
      );
  const title = () => {
    const kept = draft() ?? revision();
    if (kept === undefined) return t`Unavailable puzzle`;
    return text.title(kept) || t`Untitled draft`;
  };
  const decision = useDecision(PERMISSION.puzzlesEditContent, () => ({
    puzzleOwnerId: document()?.owner_id ?? '',
  }));
  const open = (): void =>
    openPackItem(game, props.id, decision().allowed, revision()?.id);
  return (
    <PuzzlePackItemRow
      id={props.id}
      position={props.position}
      title={title()}
      status={document()?.status === 'published' ? 'published' : 'draft'}
      caption={
        draft()?.validation_status === 'invalid' ? t`Needs corrections` : ''
      }
      first={props.first}
      last={props.last}
      disabled={props.disabled}
      open={
        decision().allowed ? 'edit' : revision() === undefined ? null : 'view'
      }
      onOpen={open}
      onUp={() => props.onUp()}
      onDown={() => props.onDown()}
      onRemove={() => props.onRemove()}
    />
  );
}
