import type {
  ContentBody,
  ContentKind,
} from '@libs/game-puzzle-shared-ts/content-types';
import type { ContentBuilderPlace } from '@libs/puzzle-draft-client-ts/content-places';
import type { ContentBuilderStanding } from '@libs/puzzle-publication-client-ts/content-builder-standing';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Authoring } from '@pkgs/ui-records-client-ts/authoring';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { DenialView } from '@pkgs/ui-semantic-client-ts/semantic-state';
import {
  Alert,
  Alerts,
  Failure,
  Loading,
  Restriction,
} from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import {
  ContentAuthorNext,
  ContentAuthorTools,
} from './content-author-actions';
import {
  ContentAuthorBoardView,
  ContentAuthorCopiesView,
  ContentAuthorDetailsView,
  ContentAuthorPreviewView,
  ContentAuthorPublishView,
} from './content-author-place-views';

export type ContentAuthorStatus = 'loading' | 'gone' | 'missing' | 'ready';

export type ContentDraftSave = {
  readonly saving: boolean;
  readonly dirty: boolean;
  readonly error: string | null;
};

export type ContentAuthorScreenViewProps = {
  readonly status: ContentAuthorStatus;
  /** Set when the person may not edit this document. */
  readonly denial?: DenialView | undefined;
  readonly documentId: string;
  /** The working copy being edited (`data-draftid` on every place). */
  readonly draftId?: string | undefined;
  readonly kind: ContentKind;
  /** The working copy's title, description, difficulty and definition. */
  readonly body: ContentBody;
  readonly save: ContentDraftSave;
  /** Another working copy was kept meanwhile: choose one before publishing. */
  readonly conflicted: boolean;
  readonly metadataDisabled: boolean;
  /** The builder is busy (saving, adopting a copy, a pack change). */
  readonly disabled: boolean;
  /** The small screen shown: the board, or one of the steps behind it. */
  readonly place: ContentBuilderPlace;
  readonly onOpen: (place: ContentBuilderPlace) => void;
  /** Where the draft stands on its way to being published. */
  readonly standing: ContentBuilderStanding;
  /** `false` while the game cannot play the draft: its board needs fixing. */
  readonly playable?: boolean | undefined;
  /**
   * `false` while there is nothing to preview: the game previews through
   * its player and cannot play the draft (its authoring `readable()`)
   * until it is corrected.
   */
  readonly previewable?: boolean | undefined;
  /** How many copies of the draft are kept. */
  readonly copies?: number | undefined;
  /** `board`: undo / redo of this session's edits. */
  readonly history?: JSX.Element;
  /** `board`: the game's editor, or the pack editor. */
  readonly stage?: JSX.Element;
  /** `preview`: the draft as a solver sees it. */
  readonly preview?: JSX.Element;
  /** `publish`: playtest, validate and publish, and why not yet. */
  readonly publication?: JSX.Element;
  /** `copies`: the draft's other saved copies, to keep working from one. */
  readonly keptCopies?: JSX.Element;
  /** The server's refusal of the last publication, said on every place. */
  readonly refusal?: JSX.Element;
  /** That refusal is in view: correcting the draft comes before publishing. */
  readonly refused?: boolean | undefined;
  /** The builder's confirmation dialogs, kept whichever place is shown. */
  readonly confirms?: JSX.Element;
  readonly onChangeBody: (body: ContentBody) => void;
  readonly onSaveAgain: () => void;
  /** Opens a pack's first draft puzzle, to finish and publish it there. */
  readonly onOpenWaiting?: (() => void) | undefined;
  readonly onViewPublication?: (() => void) | undefined;
  readonly onReturnToLibrary: () => void;
  /** Leaves the builder for wherever it was opened from. */
  readonly onLeave: () => void;
};

function useSaveLine(): (save: ContentDraftSave) => string {
  const { t } = useLingui();
  return (save) => {
    if (save.saving) return t`Saving…`;
    if (save.error !== null) return t`Not saved`;
    return save.dirty ? t`Unsaved changes` : t`Saved on this device.`;
  };
}

function SaveLine(props: {
  readonly workspace: Pick<ContentAuthorScreenViewProps, 'save'>;
}): JSX.Element {
  const line = useSaveLine();
  const failed = () =>
    !props.workspace.save.saving && props.workspace.save.error !== null;
  return (
    <Phrase
      purpose="citation"
      meaning={failed() ? 'failure' : undefined}
      update="event"
      testId="content-draft-save-status"
    >
      {line(props.workspace.save)}
    </Phrase>
  );
}

function AuthorNotices(props: {
  readonly workspace: Pick<
    ContentAuthorScreenViewProps,
    'conflicted' | 'place' | 'onOpen'
  >;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <Show when={props.workspace.conflicted}>
        <Alert
          severity="warning"
          dataSet={{ testid: 'content-author-conflict' }}
        >
          <Show
            when={props.workspace.place.screen === 'copies'}
            fallback={
              <Section purpose="description">
                <Trans>
                  Another device saved a different copy of this draft. Choose
                  the copy to keep working from before publishing.
                </Trans>
                <Show when={props.workspace.place.screen !== 'board'}>
                  <Section purpose="action">
                    <Action
                      scope="item"
                      purpose="alternative"
                      label={t`Open draft copies`}
                      run={() => props.workspace.onOpen({ screen: 'copies' })}
                      dataSet={{ testid: 'content-author-open-copies' }}
                    />
                  </Section>
                </Show>
              </Section>
            }
          >
            <Trans>
              Another device saved a different copy of this draft. Choose the
              copy to keep working from below before publishing.
            </Trans>
          </Show>
        </Alert>
      </Show>
    </>
  );
}

function AuthorAlerts(props: {
  readonly workspace: Pick<
    ContentAuthorScreenViewProps,
    'save' | 'onSaveAgain' | 'place' | 'refused' | 'refusal'
  >;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Alerts scope="page" lifetime="event">
      <Show when={props.workspace.save.error}>
        {(error) => (
          <Failure
            scope="section"
            title={t`Your changes are still here`}
            body={error()}
            retry={{
              label: t`Save again`,
              onClick: props.workspace.onSaveAgain,
            }}
          />
        )}
      </Show>
      <Show
        when={
          !(
            props.workspace.place.screen === 'publish' &&
            props.workspace.refused
          )
        }
      >
        {props.workspace.refusal}
      </Show>
    </Alerts>
  );
}

function usePlaceName(props: ContentAuthorScreenViewProps): () => string {
  const { t } = useLingui();
  return () => {
    const pack = props.kind === 'pack';
    return {
      details: t`Details`,
      board: pack ? t`Puzzles` : t`Board`,
      preview: t`Preview`,
      publish: t`Check and publish`,
      copies: t`Draft copies`,
    }[props.place.screen];
  };
}

function AuthorPlace(props: {
  readonly workspace: ContentAuthorScreenViewProps;
}): JSX.Element {
  return (
    <Switch>
      <Match when={props.workspace.place.screen === 'details'}>
        <ContentAuthorDetailsView view={props.workspace} />
      </Match>
      <Match when={props.workspace.place.screen === 'board'}>
        <ContentAuthorBoardView view={props.workspace} />
      </Match>
      <Match when={props.workspace.place.screen === 'preview'}>
        <ContentAuthorPreviewView view={props.workspace} />
      </Match>
      <Match when={props.workspace.place.screen === 'publish'}>
        <ContentAuthorPublishView view={props.workspace} />
      </Match>
      <Match when={props.workspace.place.screen === 'copies'}>
        <ContentAuthorCopiesView view={props.workspace} />
      </Match>
    </Switch>
  );
}

function AuthorStatus(props: {
  readonly workspace: ContentAuthorScreenViewProps;
}): JSX.Element {
  const name = usePlaceName(props.workspace);
  return (
    <>
      <Phrase purpose="citation" testId="content-author-stage-step">
        {name()}
      </Phrase>
      {' · '}
      <SaveLine workspace={props.workspace} />
    </>
  );
}

function AuthorTitle(props: { title: string }): JSX.Element {
  const { t } = useLingui();
  return (
    <Phrase purpose="citation" testId="content-author-title">
      {props.title || t`Untitled draft`}
    </Phrase>
  );
}

function AuthorShell(
  props: { readonly draft: ContentAuthorScreenViewProps } & {
    screen: ContentBuilderPlace['screen'];
  }
): JSX.Element {
  const board = () => props.screen === 'board';
  const back = () => {
    if (board()) return props.draft.onLeave();
    if (
      props.draft.kind === 'pack' &&
      props.draft.place.screen === 'preview' &&
      props.draft.place.puzzleId !== null
    )
      return props.draft.onOpen({ screen: 'preview', puzzleId: null });
    props.draft.onOpen({ screen: 'board' });
  };
  return (
    <>
      <AuthorAlerts workspace={props.draft} />
      <Authoring
        kind={props.draft.kind}
        id={props.draft.documentId}
        revision={props.draft.draftId}
        step={props.draft.place.screen}
        return={back}
        details={() => props.draft.onOpen({ screen: 'details' })}
        title={<AuthorTitle title={props.draft.body.title} />}
        state={<AuthorStatus workspace={props.draft} />}
        issues={<AuthorNotices workspace={props.draft} />}
        tools={
          <>
            {props.draft.history}
            <ContentAuthorTools view={props.draft} />
          </>
        }
        next={<ContentAuthorNext view={props.draft} />}
      >
        <AuthorPlace workspace={props.draft} />
      </Authoring>
    </>
  );
}

function ReturnToPuzzles(props: {
  onReturnToLibrary: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Action
      purpose="alternative"
      label={t`Return to puzzles`}
      run={() => props.onReturnToLibrary()}
      dataSet={{ testid: 'content-author-return' }}
    />
  );
}

function AuthorDenied(props: {
  denial: DenialView;
  onReturnToLibrary: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={props.denial.action === undefined}
      fallback={
        <Section purpose="denial">
          <Restriction denial={props.denial} />
          <ReturnToPuzzles onReturnToLibrary={props.onReturnToLibrary} />
        </Section>
      }
    >
      <Restriction
        denial={{
          ...props.denial,
          action: {
            label: t`Return to puzzles`,
            onPress: () => props.onReturnToLibrary(),
          },
        }}
      />
    </Show>
  );
}

function AuthorUnavailable(props: {
  gone: boolean;
  onReturnToLibrary: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Failure
      scope="page"
      title={
        props.gone
          ? t`This draft is no longer here`
          : t`This draft is not available on this device`
      }
      body={
        props.gone
          ? t`It was removed, or it belongs to another account. Return to your puzzles to open another.`
          : t`Return to your library, reconnect and open it again. Your saved work stays kept.`
      }
      secondary={{
        label: t`Return to puzzles`,
        onClick: () => props.onReturnToLibrary(),
      }}
    />
  );
}

/**
 * The puzzle or pack builder, presentational, as small screens under one
 * shell. `board` is the builder itself, laid out as a puzzle is played: the
 * game's editor or the pack's puzzles as the screen, headed by the way
 * back, the title and the details, one status line over it, and a bar
 * under it with undo and redo, a preview, the draft copies and the one next
 * step toward publishing. `details` is the form for the title, description
 * and difficulty; `preview` the draft as a solver sees
 * it; `publish` playtesting, validating and publishing; `copies` the kept
 * draft copies. The shell shows on every place: the draft's title, its
 * save line, a failed save, a conflicting copy, a refused publication, and
 * the confirmation dialogs — or loading, denied, gone and
 * not-on-this-device states. Smart widgets arrive as slots, each drawn
 * only on its place.
 */
export function ContentAuthorScreenView(
  props: ContentAuthorScreenViewProps
): JSX.Element {
  return (
    <Switch>
      <Match when={props.status === 'loading'}>
        <Loading scope="page" />
      </Match>
      <Match when={props.denial}>
        {(denial) => (
          <AuthorDenied
            denial={denial()}
            onReturnToLibrary={props.onReturnToLibrary}
          />
        )}
      </Match>
      <Match when={props.status === 'ready'}>
        <AuthorShell draft={props} screen={props.place.screen} />
        {props.confirms}
      </Match>
      <Match when={props.status === 'gone' || props.status === 'missing'}>
        <AuthorUnavailable
          gone={props.status === 'gone'}
          onReturnToLibrary={props.onReturnToLibrary}
        />
      </Match>
    </Switch>
  );
}
