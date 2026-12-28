import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Change } from '@platform/ui-semantic-client/semantic-surface';
import type { ContentDraft } from '@product/game-puzzle-shared/content-types';
import { useContentText } from '@product/moderation-client/use-content-text';
import { usePuzzlePacksLibraryState } from '@product/puzzle-draft-client/puzzle-packs-library-context';
import { byContentId } from '@product/puzzle-draft-client/use-content-pages';
import { Continuation } from '@product/ui-records-client/listing';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';

export type ContentAuthorCopy = {
  readonly id: string;
  readonly title: string;
  readonly difficulty: string;
  readonly description: string;
  readonly conflicted: boolean;
  readonly validation: ContentDraft['validation_status'];
};

function CopyOrigin(props: { copy: ContentAuthorCopy }): JSX.Element {
  const { t } = useLingui();
  const here = () => t`Saved on this device`;
  const elsewhere = () => t`Saved on another device`;
  return (
    <Show when={props.copy.conflicted} fallback={here()}>
      <Phrase purpose="citation" meaning="warning">
        {elsewhere()}
      </Phrase>
    </Show>
  );
}

function CopyCaption(props: {
  copy: ContentAuthorCopy;
  current: boolean;
}): JSX.Element {
  const { t } = useLingui();
  const details = () =>
    [props.copy.difficulty.trim(), props.copy.description.trim()]
      .filter((part) => part !== '')
      .join(' · ');
  return (
    <Section purpose="sequence">
      <Phrase purpose="citation">
        <Show when={props.current}>
          <Phrase purpose="citation" meaning="active">
            {t`Editing now`}
          </Phrase>
          {' · '}
        </Show>
        <CopyOrigin copy={props.copy} />
        {' · '}
        {
          {
            valid: t`passed its check`,
            invalid: t`needs changes`,
            unchecked: t`not checked yet`,
          }[props.copy.validation]
        }
      </Phrase>
      <Show when={details() !== ''}>
        <Phrase purpose="description">{details()}</Phrase>
      </Show>
    </Section>
  );
}

function CopyRow(props: {
  copy: ContentAuthorCopy;
  current: boolean;
  conflicted: boolean;
  disabled: boolean;
  onSelect: (draftId: string) => void;
}): JSX.Element {
  const { t } = useLingui();
  const title = () => props.copy.title.trim() || t`Untitled draft`;
  const selectable = () => !props.current || props.conflicted;
  return (
    <Entry
      behavior="open"
      topic={props.current ? 'currentDraft' : 'draftCopy'}
      title={title()}
      description={<CopyCaption copy={props.copy} current={props.current} />}
      selected={props.current}
      control={
        <Show when={selectable() && !props.disabled}>
          <Phrase purpose="navigation">{t`Use copy`}</Phrase>
        </Show>
      }
      disabled={props.disabled && selectable()}
      whenAvailable={
        selectable() ? () => props.onSelect(props.copy.id) : undefined
      }
      dataSet={{ testid: `content-use-copy-${props.copy.id}` }}
    />
  );
}

/**
 * The draft's kept copies, presentational. What choosing does and that
 * nothing is deleted is said before the list. Each copy reads by its
 * title, then where it was saved, whether it passed its check and its
 * details, so copies can be told apart before one is chosen; the one
 * being edited is marked, and a copy from another device is called out.
 */
export function ContentAuthorCopiesListView(props: {
  copies: readonly ContentAuthorCopy[];
  currentId: string;
  /** During a conflict the copy being edited can also become the working draft. */
  conflicted?: boolean | undefined;
  disabled: boolean;
  /** Asks to keep working from the copy `draftId`. */
  onSelect: (draftId: string) => void;
  /** More copies to read, a page at a time. */
  more?: JSX.Element;
}): JSX.Element {
  return (
    <>
      <Narrative purpose="metadata" testId="content-copies-explanation">
        <Show
          when={props.copies.length > 1 || props.conflicted === true}
          fallback={
            <Trans>
              This is the only copy so far. Every save keeps a copy you can
              return to here, and nothing is deleted.
            </Trans>
          }
        >
          <Show
            when={props.disabled}
            fallback={
              <Trans>
                Every save keeps a copy. Choose one to keep working from it.
                Nothing is deleted: the other copies stay here, and published
                editions do not change.
              </Trans>
            }
          >
            <Trans>
              Your changes must be saved before switching copies. All your saved
              copies stay here.
            </Trans>
          </Show>
        </Show>
      </Narrative>
      <Collection scope="topic">
        <For each={props.copies}>
          {(copy) => (
            <CopyRow
              copy={copy}
              current={copy.id === props.currentId}
              conflicted={props.conflicted === true}
              disabled={props.disabled}
              onSelect={props.onSelect}
            />
          )}
        </For>
      </Collection>
      {props.more}
    </>
  );
}

/**
 * The draft's kept copies, a page at a time, the one being edited marked.
 * Choosing another asks first; the builder's shell owns that dialog.
 */
export function ContentAuthorCopiesList(props: {
  copies: readonly ContentDraft[];
  workingId: string | null;
  disabled: boolean;
  currentId: string;
  conflicted: boolean;
  /** Asks to keep working from the copy `draftId`. */
  onSelect: (draftId: string) => void;
}): JSX.Element {
  const { t } = useLingui();
  const data = usePuzzlePacksLibraryState();
  const text = useContentText();
  const byId = createMemo(
    () => new Map(props.copies.map((draft) => [draft.id, draft]))
  );
  const shown = createMemo((): ContentAuthorCopy[] => {
    const ids = new Set<string>();
    const working = props.workingId;
    if (props.conflicted) {
      ids.add(props.currentId);
      if (working !== null && byId().has(working)) ids.add(working);
    }
    for (const draft of props.copies
      .toSorted(byContentId)
      .slice(0, data.pages.drafts.limit()))
      ids.add(draft.id);
    ids.add(props.currentId);
    return [...ids].map((id) => {
      const draft = byId().get(id);
      return {
        id,
        title: text.title(draft),
        difficulty: draft?.difficulty ?? '',
        description: text.description(draft),
        conflicted:
          props.conflicted && (id === working || id === props.currentId)
            ? id === working
            : (draft?.conflicted ?? false),
        validation: draft?.validation_status ?? 'unchecked',
      };
    });
  });
  return (
    <ContentAuthorCopiesListView
      copies={shown()}
      currentId={props.currentId}
      conflicted={props.conflicted && byId().has(props.currentId)}
      disabled={props.disabled || props.workingId === null}
      onSelect={props.onSelect}
      more={
        <Continuation
          page={data.pages.drafts}
          loadedCount={data.pages.drafts.limit()}
          label={t`Loading more draft copies`}
        />
      }
    />
  );
}

/** The confirm before the draft continues from another kept copy. */
export function ContentCopyConfirm(props: {
  visible: boolean;
  /** The chosen copy's title, named in the question. */
  title: string;
  disabled: boolean;
  onClose: () => void;
  /** Makes the chosen copy the working draft; rejects with what to say. */
  onChoose: () => Promise<void>;
}): JSX.Element {
  return (
    <Change
      consequence="change"
      visible={props.visible}
      onClose={() => props.onClose()}
      title={
        props.title.trim() === '' ? (
          <Trans>Keep working from this copy?</Trans>
        ) : (
          <Trans>Keep working from “{props.title.trim()}”?</Trans>
        )
      }
      message={
        <Trans>
          Your draft will continue from this copy. The copy you are editing now
          and your other draft copies stay saved.
        </Trans>
      }
      errorTitle={<Trans>Couldn't switch to this copy</Trans>}
      errorBody={
        <Trans>
          You're still on the copy you had, and every copy is saved. Check your
          connection and try again.
        </Trans>
      }
      operation={() => props.onChoose()}
      submitLabel={<Trans>Use copy</Trans>}
      successTitle={<Trans>Working copy chosen</Trans>}
      submitDisabled={props.disabled}
      submitDataSet={{ testid: 'content-use-copy-confirm' }}
      dismissDataSet={{ testid: 'content-use-copy-dismiss' }}
    />
  );
}
