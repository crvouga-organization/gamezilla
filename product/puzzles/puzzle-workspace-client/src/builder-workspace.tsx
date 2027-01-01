import { contentPlaceOf } from '@product/puzzle-draft-client/content-places';
import {
  useContentGame,
  useContentPlace,
} from '@product/puzzle-draft-client/game-context';
import { usePuzzlePacksLibraryState } from '@product/puzzle-draft-client/puzzle-packs-library-context';
import type {
  BuilderInput,
  ContentAuthorWorkspace,
} from '@product/puzzle-draft-client/use-content-author-workspace';
import type { ContentAuthorPublication } from '@product/puzzle-publication-client/author-publication';
import { ContentPublicationControls } from '@product/puzzle-publication-client/content-publication-controls';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo } from 'solid-js';
import { ContentAuthorConfirms } from './content-author-confirms';
import { ContentAuthorCopiesList } from './content-author-copies-list';
import { ContentAuthorScreenView } from './content-author-screen-view';
import { ContentDraftHistory } from './content-draft-history';

type WorkspaceProps = BuilderInput & {
  workspace: ContentAuthorWorkspace;
  publication: ContentAuthorPublication;
  editingLocked?: boolean;
  boardEditable?: boolean;
  previewable?: boolean;
  stage: JSX.Element;
  preview: JSX.Element;
  playtest?: (next: Accessor<boolean>) => JSX.Element;
  confirms?: JSX.Element;
};

function useBuilderCopies(props: WorkspaceProps) {
  const data = usePuzzlePacksLibraryState();
  const copies = createMemo(() =>
    data
      .content()
      .drafts.filter((draft) => draft.document_id === props.document.id)
  );
  return {
    rows: copies,
    get onReturnWithoutCopy() {
      const current = props.workspace.writer.draftId();
      return copies().some((draft) => draft.id !== current)
        ? undefined
        : props.onReturnToLibrary;
    },
  };
}

function workspaceSlots(props: WorkspaceProps, disabled: Accessor<boolean>) {
  const { workspace, publication } = props;
  const { writer } = workspace;
  const nav = useContentPlace();
  const copies = useBuilderCopies(props);
  return {
    copies,
    get history() {
      return (
        <ContentDraftHistory
          writer={writer}
          history={workspace.history}
          disabled={disabled() || workspace.conflicted() || writer.dirty()}
        />
      );
    },
    get publication() {
      return (
        <ContentPublicationControls
          document={props.document}
          publication={publication}
          disabled={disabled() || workspace.conflicted()}
          before={props.playtest}
          onReturnWithoutCopy={copies.onReturnWithoutCopy}
          onWithdraw={() => workspace.setWithdrawing(true)}
          onFix={(screen) => nav.open({ screen })}
        />
      );
    },
    get keptCopies() {
      return (
        <ContentAuthorCopiesList
          copies={copies.rows()}
          workingId={props.document.working_draft_id}
          currentId={writer.draftId()}
          conflicted={workspace.conflicted()}
          disabled={disabled() || writer.dirty()}
          onSelect={workspace.copyChoice.select}
        />
      );
    },
    get confirms() {
      return (
        <>
          <ContentAuthorConfirms
            document={props.document}
            workspace={workspace}
            publication={publication}
            disabled={disabled()}
          />
          {props.confirms}
        </>
      );
    },
  };
}

export function BuilderWorkspace(props: WorkspaceProps): JSX.Element {
  const { workspace, publication } = props;
  const { writer } = workspace;
  const game = useContentGame();
  const nav = useContentPlace();
  const disabled = () => writer.saving() || props.editingLocked === true;
  const slots = workspaceSlots(props, disabled);
  const recovery = () => {
    if (props.boardEditable !== false) return undefined;
    return slots.copies.onReturnWithoutCopy ? 'library' : 'copies';
  };
  return (
    <ContentAuthorScreenView
      status="ready"
      documentId={props.document.id}
      draftId={writer.draftId()}
      kind={props.document.kind}
      body={writer.body()}
      save={{
        saving: writer.saving(),
        dirty: writer.dirty(),
        error: writer.error(),
      }}
      conflicted={workspace.conflicted() && !props.editingLocked}
      metadataDisabled={props.editingLocked === true}
      disabled={disabled()}
      place={contentPlaceOf('builder', nav.place())}
      onOpen={nav.open}
      standing={publication.standing()}
      playable={publication.playable()}
      recovery={recovery()}
      previewable={props.previewable}
      copies={slots.copies.rows().length}
      stage={props.stage}
      preview={props.preview}
      history={slots.history}
      publication={slots.publication}
      keptCopies={slots.keptCopies}
      confirms={slots.confirms}
      refusal={publication.status.refusal()}
      refused={publication.status.refused()}
      onChangeBody={writer.change}
      onSaveAgain={() => void writer.save()}
      onOpenWaiting={publication.openWaiting}
      onViewPublication={publication.viewPublication}
      onReturnToLibrary={props.onReturnToLibrary}
      onLeave={game.back}
    />
  );
}
