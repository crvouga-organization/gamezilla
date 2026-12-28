import type {
  ContentDocument,
  ContentDraft,
} from '@product/game-puzzle-shared/content-types';
import { useDecision } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { useDeniedView } from '@product/puzzle-draft-client/use-denied-view';
import type { JSX } from '@solidjs/web';
import type { Accessor } from 'solid-js';
import type { ContentAuthorPublication } from './author-publication';
import { ContentPublicationControlsView } from './content-publication-controls-view';
import type { FixPlace } from './content-publication-steps';

function validationMessage(draft: ContentDraft | undefined): string {
  if (draft?.validation_status !== 'invalid') return '';
  try {
    const issues: unknown = JSON.parse(draft.validation_issues);
    return Array.isArray(issues)
      ? issues
          .flatMap((issue) =>
            typeof issue === 'object' &&
            issue !== null &&
            'message' in issue &&
            typeof issue.message === 'string'
              ? [issue.message]
              : []
          )
          .join(' ')
      : '';
  } catch {
    return '';
  }
}

function issueTarget(code: string | null): FixPlace | undefined {
  if (code === null || code === 'PUZZLE_PLAYTEST_INCOMPLETE') return undefined;
  if (code === 'PACK_DETAILS_INVALID') return 'copies';
  return code === 'PUZZLE_TITLE_REQUIRED' ? 'details' : 'board';
}

function checkIssue(draft: ContentDraft | undefined): string | null {
  if (draft?.validation_status !== 'invalid') return null;
  try {
    const issues: unknown = JSON.parse(draft.validation_issues);
    const first: unknown = Array.isArray(issues) ? issues[0] : undefined;
    return typeof first === 'object' &&
      first !== null &&
      'code' in first &&
      typeof first.code === 'string'
      ? first.code
      : null;
  } catch {
    return null;
  }
}

/**
 * The builder's publish screen wired to the draft's standing and the
 * publish permission; `before` (a puzzle's playtest) comes first among its
 * actions, and withdrawing asks the builder's shell to confirm.
 */
export function ContentPublicationControls(props: {
  document: ContentDocument;
  publication: ContentAuthorPublication;
  disabled: boolean;
  before?: ((next: Accessor<boolean>) => JSX.Element) | undefined;
  onWithdraw: () => void;
  onReturnWithoutCopy: (() => void) | undefined;
  /** Opens the place that corrects what blocks publishing. */
  onFix: (where: FixPlace) => void;
}): JSX.Element {
  const decision = useDecision(PERMISSION.puzzlesPublishContent, () => ({
    puzzleOwnerId: props.document.owner_id,
  }));
  const publishDenial = useDeniedView({
    get decision() {
      return decision();
    },
  });
  const tools = () => props.publication.tools;
  return (
    <ContentPublicationControlsView
      before={props.before}
      kind={props.document.kind}
      validation={tools().draft()?.validation_status ?? null}
      validationMessage={validationMessage(tools().draft())}
      fixTarget={issueTarget(
        checkIssue(tools().draft()) ?? props.publication.status.refusalIssue()
      )}
      proven={tools().proven()}
      waitingOn={props.publication.waitingOn()}
      packGap={props.publication.packGap()}
      onReturnWithoutCopy={props.onReturnWithoutCopy}
      pending={props.publication.status.pending()}
      copyState={props.publication.copyState()}
      publishDenial={publishDenial()}
      published={
        props.document.status === 'published' &&
        props.document.published_revision_id !== null
      }
      disabled={props.disabled}
      playable={props.publication.playable()}
      onValidate={tools().validate}
      onPublish={tools().publish}
      onViewPublication={props.publication.viewPublication}
      onWithdraw={
        props.document.status === 'published' ? props.onWithdraw : undefined
      }
      onFix={props.onFix}
      refused={props.publication.status.refused()}
      refusalIssue={props.publication.status.refusalIssue()}
      onOpenWaiting={props.publication.openWaiting}
    />
  );
}
