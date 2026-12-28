import { useLingui } from '@platform/lingui-solid-client/macro';
import { useContentText } from '@product/moderation-client/use-content-text';
import { useDecision } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  type ContentGame,
  useContentGame,
} from '@product/puzzle-draft-client/game-context';
import type { JSX } from '@solidjs/web';
import type { PackPuzzle } from './pack-contents';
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

function usePackCaption() {
  const { t } = useLingui();
  return (puzzle: PackPuzzle, editable: boolean): string => {
    if (puzzle.document?.status === 'withdrawn')
      return editable
        ? t`Publish a new edition or remove this puzzle from the pack.`
        : t`Remove this puzzle or wait for its author to publish again.`;
    if (!puzzle.source) return t`This copy is unavailable on this device.`;
    if ('validation_status' in puzzle.source)
      return puzzle.source.validation_status === 'invalid'
        ? t`Needs corrections`
        : t`Publish this puzzle before publishing the pack.`;
    if (puzzle.earlier) return t`This pack keeps an earlier edition.`;
    return editable && puzzle.document?.working_draft_id !== puzzle.source.id
      ? t`Open to edit your draft. This pack keeps the published edition.`
      : '';
  };
}

export function PuzzlePackItem(props: {
  puzzle: PackPuzzle;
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
  const text = useContentText();
  const caption = usePackCaption();
  const document = () => props.puzzle.document;
  const revisionId = () => {
    const source = props.puzzle.source;
    return document()?.status === 'published' && source && 'edition' in source
      ? source.id
      : undefined;
  };
  const title = () => {
    const source = props.puzzle.source;
    if (!source) return t`Unavailable puzzle`;
    return text.title(source).trim() || t`Untitled draft`;
  };
  const decision = useDecision(PERMISSION.puzzlesEditContent, () => ({
    puzzleOwnerId: document()?.owner_id ?? '',
  }));
  const editable = () => document() !== undefined && decision().allowed;
  const open = (): void =>
    openPackItem(game, props.puzzle.id, editable(), revisionId());
  return (
    <PuzzlePackItemRow
      id={props.puzzle.id}
      position={props.position}
      title={title()}
      status={document()?.status}
      caption={caption(props.puzzle, editable())}
      first={props.first}
      last={props.last}
      disabled={props.disabled}
      open={editable() ? 'edit' : revisionId() === undefined ? null : 'view'}
      onOpen={open}
      onUp={() => props.onUp()}
      onDown={() => props.onDown()}
      onRemove={() => props.onRemove()}
    />
  );
}
