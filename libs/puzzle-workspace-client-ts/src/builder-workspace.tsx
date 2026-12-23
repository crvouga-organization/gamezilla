import { contentPlaceOf } from '@libs/puzzle-draft-client-ts/content-places';
import {
  useContentGame,
  useContentPlace,
} from '@libs/puzzle-draft-client-ts/game-context';
import { useContentLibraryState } from '@libs/puzzle-draft-client-ts/library-context';
import type {
  BuilderInput,
  ContentAuthorWorkspace,
} from '@libs/puzzle-draft-client-ts/use-content-author-workspace';
import type { ContentAuthorPublication } from '@libs/puzzle-publication-client-ts/author-publication';
import { ContentPublicationControls } from '@libs/puzzle-publication-client-ts/content-publication-controls';
import type { JSX } from '@solidjs/web';
import type { Accessor } from 'solid-js';
import { ContentAuthorConfirms } from './content-author-confirms';
import { ContentAuthorCopiesList } from './content-author-copies-list';
import { ContentAuthorScreenView } from './content-author-screen-view';
import { ContentDraftHistory } from './content-draft-history';

type WorkspaceProps = BuilderInput & {
  workspace: ContentAuthorWorkspace;
  publication: ContentAuthorPublication;
  editingLocked?: boolean;
  previewable?: boolean;
  stage: JSX.Element;
  preview: JSX.Element;
  playtest?: (next: Accessor<boolean>) => JSX.Element;
  confirms?: JSX.Element;
};

function WorkspacePublication(props: {
  readonly input: WorkspaceProps;
  readonly disabled: boolean;
}): JSX.Element {
  const nav = useContentPlace();
  return (
    <ContentPublicationControls
      document={props.input.document}
      publication={props.input.publication}
      disabled={props.disabled || props.input.workspace.conflicted()}
      before={props.input.playtest}
      onWithdraw={() => props.input.workspace.setWithdrawing(true)}
      onFix={(screen) => nav.open({ screen })}
    />
  );
}

function WorkspaceConfirms(props: {
  readonly input: WorkspaceProps;
  readonly disabled: boolean;
}): JSX.Element {
  return (
    <>
      <ContentAuthorConfirms
        workspace={props.input.workspace}
        publication={props.input.publication}
        disabled={props.disabled}
      />
      {props.input.confirms}
    </>
  );
}

function WorkspaceHistory(props: {
  readonly workspace: ContentAuthorWorkspace;
  readonly disabled: boolean;
}): JSX.Element {
  return (
    <ContentDraftHistory
      writer={props.workspace.writer}
      history={props.workspace.history}
      disabled={
        props.disabled ||
        props.workspace.conflicted() ||
        props.workspace.writer.dirty()
      }
    />
  );
}

function WorkspaceCopies(props: {
  readonly input: WorkspaceProps;
  readonly disabled: boolean;
}): JSX.Element {
  return (
    <ContentAuthorCopiesList
      document={props.input.document}
      currentId={props.input.workspace.writer.draftId()}
      disabled={props.disabled || props.input.workspace.writer.dirty()}
      onSelect={props.input.workspace.copyChoice.select}
    />
  );
}

export function BuilderWorkspace(props: WorkspaceProps): JSX.Element {
  const game = useContentGame();
  const nav = useContentPlace();
  const data = useContentLibraryState();
  const disabled = () =>
    props.workspace.writer.saving() || props.editingLocked === true;
  return (
    <ContentAuthorScreenView
      status="ready"
      documentId={props.document.id}
      draftId={props.workspace.writer.draftId()}
      kind={props.document.kind}
      body={props.workspace.writer.body()}
      save={{
        saving: props.workspace.writer.saving(),
        dirty: props.workspace.writer.dirty(),
        error: props.workspace.writer.error(),
      }}
      conflicted={props.workspace.conflicted() && !props.editingLocked}
      metadataDisabled={props.editingLocked === true}
      disabled={disabled()}
      place={contentPlaceOf('builder', nav.place())}
      onOpen={nav.open}
      standing={props.publication.standing()}
      playable={props.publication.playable()}
      previewable={props.previewable}
      copies={
        data
          .content()
          .drafts.filter((draft) => draft.document_id === props.document.id)
          .length
      }
      stage={props.stage}
      preview={props.preview}
      history={
        <WorkspaceHistory workspace={props.workspace} disabled={disabled()} />
      }
      publication={<WorkspacePublication input={props} disabled={disabled()} />}
      keptCopies={<WorkspaceCopies input={props} disabled={disabled()} />}
      confirms={<WorkspaceConfirms input={props} disabled={disabled()} />}
      refusal={props.publication.status.refusal()}
      refused={props.publication.status.refused()}
      onChangeBody={props.workspace.writer.change}
      onSaveAgain={() => void props.workspace.writer.save()}
      onOpenWaiting={props.publication.openWaiting}
      onViewPublication={props.publication.viewPublication}
      onReturnToLibrary={props.onReturnToLibrary}
      onLeave={game.back}
    />
  );
}
