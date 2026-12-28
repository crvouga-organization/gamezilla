import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
  EntryOperation,
  Options,
} from '@platform/ui-semantic-client/semantic-collection';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import {
  Region,
  Related,
  Section,
} from '@platform/ui-semantic-client/semantic-section';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import {
  ContentDifficultyChip,
  ContentRowCaption,
  ContentStatusChip,
} from '@product/puzzle-publication-client/content-chips';
import { UnreadablePack } from '@product/puzzle-publication-client/content-unavailable';
import { Publication } from '@product/ui-records-client/library';

import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';

type PuzzlePackCandidate = {
  readonly id: string;
  readonly title: string;
  readonly caption: string;
  readonly preview?: string | undefined;
};

export type PuzzlePackItemRowProps = {
  /** The puzzle's document id. */
  readonly id: string;
  readonly title: string;
  /** What the author still has to do with it; empty when nothing. */
  readonly caption: string;
  /** The puzzle's publication status, when known. */
  readonly status?: 'published' | 'draft' | 'withdrawn' | undefined;
  /** Where it comes in the pack, from 1: the row's number. */
  readonly position: number;

  readonly first: boolean;
  readonly last: boolean;
  readonly disabled: boolean;
  /** `edit` for the author's own puzzle; `view` opens its published edition. */
  readonly open: 'edit' | 'view' | null;
  readonly onOpen: () => void;
  readonly onUp: () => void;
  readonly onDown: () => void;
  readonly onRemove: () => void;
};

function PackRowMenu(props: {
  readonly pack: Pick<
    PuzzlePackItemRowProps,
    'title' | 'disabled' | 'first' | 'onUp' | 'last' | 'onDown' | 'onRemove'
  >;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Options
      scope="sequence"
      name={t`Move or remove ${props.pack.title}`}
      actions={[
        {
          task: 'up',
          label: t`Move up`,
          disabled: props.pack.disabled || props.pack.first,
          run: () => props.pack.onUp(),
          dataSet: { testid: 'content-pack-up' },
        },
        {
          task: 'down',
          label: t`Move down`,
          disabled: props.pack.disabled || props.pack.last,
          run: () => props.pack.onDown(),
          dataSet: { testid: 'content-pack-down' },
        },
        {
          task: 'remove',
          label: t`Remove from pack`,
          disabled: props.pack.disabled,
          run: () => props.pack.onRemove(),
          dataSet: { testid: 'content-pack-remove' },
        },
      ]}
      dataSet={{ testid: 'content-pack-menu' }}
    />
  );
}

/**
 * One puzzle in the pack: its number in the pack's order leads the row,
 * the whole row opens it (to edit, or its
 * published edition), its title over what the author still has to do
 * with it and its status chip, and beside the row a "…"
 * menu holding the rest: move it earlier or later, take it out.
 */
export function PuzzlePackItemRow(props: PuzzlePackItemRowProps): JSX.Element {
  return (
    <Entry
      behavior="open"
      identity={
        <Phrase purpose="sequence" testId={`content-pack-position-${props.id}`}>
          {String(props.position)}
        </Phrase>
      }
      title={props.title}
      description={
        <Show when={props.status} fallback={props.caption || undefined}>
          {(status) => (
            <ContentRowCaption description={props.caption}>
              <ContentStatusChip status={status()} />
            </ContentRowCaption>
          )}
        </Show>
      }
      secondaryAction={<PackRowMenu pack={props} />}
      disabled={props.disabled}
      whenAvailable={props.open === null ? undefined : () => props.onOpen()}
      dataSet={{ testid: `content-pack-item-${props.id}` }}
    />
  );
}

export type PuzzlePackEditorViewProps = {
  /** The working pack could be read; otherwise a kept copy is the way on. */
  readonly readable: boolean;
  /** Opens the kept copies; left out when no other copy is kept. */
  readonly onChooseCopy?: (() => void) | undefined;
  readonly onReturnToLibrary: () => void;
  /** How many puzzles the pack holds. */
  readonly count: number;
  /** One `PuzzlePackItemRow` per puzzle, in the pack's order. */
  readonly order: JSX.Element;
  readonly candidates: readonly PuzzlePackCandidate[];
  readonly loadingCandidates?: boolean;
  readonly addDisabled: boolean;
  readonly onAdd: (revisionId: string) => void;
  /** The game's board preview for a candidate's thumbnail. */
  readonly renderPreview?: ((definition: string) => JSX.Element) | undefined;
  readonly loadMore?: JSX.Element;
  /** Making a new puzzle draft inside the pack, and opening it. */
  readonly create?: JSX.Element;
};

function CandidateRow(
  props: Pick<
    PuzzlePackEditorViewProps,
    'renderPreview' | 'addDisabled' | 'onAdd'
  > & { id: string; candidate: PuzzlePackCandidate | undefined }
) {
  const { t } = useLingui();
  const [previewLabel, setPreviewLabel] = createSignal<string>();
  const details = () =>
    [previewLabel(), props.candidate?.title, props.candidate?.caption]
      .filter(Boolean)
      .join(' ');
  return (
    <Entry
      behavior="perform"
      dataSet={{ testid: `content-add-puzzle-${props.id}` }}
      identity={
        <Publication
          kind="puzzle"
          purpose="candidate"
          onPreviewLabel={setPreviewLabel}
          preview={props.candidate?.preview}
          renderPreview={props.renderPreview}
        />
      }
      title={props.candidate?.title}
      description={
        <Show when={props.candidate?.caption}>
          {(difficulty) => <ContentDifficultyChip difficulty={difficulty()} />}
        </Show>
      }
      name={t`Add ${details()} to the pack`}
      control={<EntryOperation operation="create" />}
      disabled={props.addDisabled}
      run={() => props.onAdd(props.id)}
    />
  );
}

function NoCandidates(props: {
  readonly searching: boolean;
  readonly clear: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={props.searching}
      fallback={
        <Empty
          scope="section"
          subject="puzzle"
          title={t`No published puzzles available to add.`}
          body={t`Publish a puzzle, or create one in this pack.`}
        />
      }
    >
      <Empty
        scope="section"
        subject="search"
        announce
        title={t`No matching puzzles.`}
        body={t`Try another title or difficulty.`}
        action={{ label: t`Clear search`, onClick: props.clear }}
      />
    </Show>
  );
}

function matchingCandidates(
  candidates: readonly PuzzlePackCandidate[],
  query: string
) {
  const terms = query.trim().toLowerCase().split(/\s+/);
  const matches = candidates.filter((entry) => {
    const text = `${entry.title} ${entry.caption}`.toLowerCase();
    return terms.every((term) => text.includes(term));
  });
  return new Map(matches.map((entry) => [entry.id, entry]));
}

function Candidates(props: {
  readonly pack: Pick<
    PuzzlePackEditorViewProps,
    | 'candidates'
    | 'loadingCandidates'
    | 'renderPreview'
    | 'addDisabled'
    | 'onAdd'
    | 'loadMore'
  >;
}): JSX.Element {
  const { t } = useLingui();
  const [query, setQuery] = createSignal('');
  const visible = createMemo(() =>
    matchingCandidates(props.pack.candidates, query())
  );
  return (
    <Section purpose="preference">
      <Field
        meaning="search"
        label={t`Find a published puzzle`}
        placeholder={t`Search by title or difficulty`}
        value={query()}
        onEdit={setQuery}
        dataSet={{ testid: 'content-pack-search', sensitive: 'true' }}
      />
      <Region purpose="candidates" name={t`Published puzzles`}>
        <Collection scope="topic">
          <Show
            when={visible().size > 0 || props.pack.loadingCandidates}
            fallback={
              <NoCandidates
                searching={query().trim() !== ''}
                clear={() => setQuery('')}
              />
            }
          >
            <For each={Array.from(visible().keys())}>
              {(id) => {
                const candidate = () => visible().get(id);
                return (
                  <CandidateRow
                    id={id}
                    candidate={candidate()}
                    renderPreview={props.pack.renderPreview}
                    addDisabled={props.pack.addDisabled}
                    onAdd={props.pack.onAdd}
                  />
                );
              }}
            </For>
          </Show>
        </Collection>
        {props.pack.loadMore}
      </Region>
    </Section>
  );
}

/**
 * The pack builder's stage, presentational: the puzzles the pack holds,
 * in order, each with its tools; then published puzzles to add and a new
 * puzzle to create inside it. Where there is room the pack's list takes a
 * board's measure and the ways to add sit beside it, so each row's tools
 * stay near its title; narrower, they follow the list. `PuzzlePackEditor`
 * wires it to the working pack.
 */
export function PuzzlePackEditorView(
  props: PuzzlePackEditorViewProps
): JSX.Element {
  return (
    <Related relationship="author" testId="content-pack-editor">
      <PackOrder pack={props} />
      <Show when={props.readable}>
        <Section purpose="form">
          {props.create}
          <Candidates pack={props} />
        </Section>
      </Show>
    </Related>
  );
}

function PackOrder(props: {
  readonly pack: Pick<
    PuzzlePackEditorViewProps,
    'readable' | 'count' | 'order' | 'onChooseCopy' | 'onReturnToLibrary'
  >;
}): JSX.Element {
  return (
    <Show
      when={props.pack.readable}
      fallback={
        <UnreadablePack
          onChooseCopy={props.pack.onChooseCopy}
          onReturnToLibrary={props.pack.onReturnToLibrary}
        />
      }
    >
      <Collection
        scope="topic"
        title={<Trans>Puzzles in this pack</Trans>}
        dataSet={{ testid: 'content-pack-order' }}
        note={
          <Show when={props.pack.count > 0}>
            <Trans>
              Solvers see this order. Open a puzzle to view or edit it. Use its
              menu to move or remove it.
            </Trans>
          </Show>
        }
      >
        <Show
          when={props.pack.count > 0}
          fallback={
            <Empty
              scope="section"
              subject="puzzle"
              title={<Trans>No puzzles yet</Trans>}
              body={
                <Trans>
                  Create a new puzzle, or add a published one from the list.
                </Trans>
              }
            />
          }
        >
          {props.pack.order}
        </Show>
      </Collection>
    </Show>
  );
}
