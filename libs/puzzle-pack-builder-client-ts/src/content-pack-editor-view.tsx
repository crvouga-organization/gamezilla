import {
  ContentRowCaption,
  ContentStatusChip,
} from '@libs/puzzle-publication-client-ts/content-chips';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Publication } from '@pkgs/ui-records-client-ts/library';
import {
  Collection,
  Entry,
  EntryOperation,
  Options,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Field } from '@pkgs/ui-semantic-client-ts/semantic-field';
import {
  Region,
  Related,
  Section,
} from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Empty, Failure } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';

type ContentPackCandidate = {
  readonly id: string;
  readonly title: string;
  readonly caption: string;
  readonly preview?: string | undefined;
};

export type ContentPackItemRowProps = {
  /** The puzzle's document id. */
  readonly id: string;
  readonly title: string;
  /** What the author still has to do with it; empty when nothing. */
  readonly caption: string;
  /** Published, or still a draft: a status chip under the title. */
  readonly status?: 'published' | 'draft' | undefined;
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
    ContentPackItemRowProps,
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
export function ContentPackItemRow(
  props: ContentPackItemRowProps
): JSX.Element {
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

export type ContentPackEditorViewProps = {
  /** The working pack could be read; otherwise a kept copy is the way on. */
  readonly readable: boolean;
  /** Opens the kept copies; left out when no other copy is kept. */
  readonly onChooseCopy?: (() => void) | undefined;
  readonly onReturnToLibrary: () => void;
  /** How many puzzles the pack holds. */
  readonly count: number;
  /** One `ContentPackItemRow` per puzzle, in the pack's order. */
  readonly order: JSX.Element;
  readonly candidates: readonly ContentPackCandidate[];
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
    ContentPackEditorViewProps,
    'renderPreview' | 'addDisabled' | 'onAdd'
  > & { id: string; candidate: ContentPackCandidate | undefined }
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
        props.candidate?.caption !== undefined &&
        props.candidate.caption.length > 0
          ? props.candidate.caption
          : undefined
      }
      name={t`Add ${details()} to the pack`}
      control={<EntryOperation operation="create" />}
      disabled={props.addDisabled}
      run={() => props.onAdd(props.id)}
    />
  );
}

function NoCandidates(props: { readonly searching: boolean }): JSX.Element {
  const { t } = useLingui();
  return (
    <Empty
      scope="section"
      subject={props.searching ? 'search' : 'puzzle'}
      title={
        props.searching
          ? t`No matching puzzles.`
          : t`No published puzzles available to add.`
      }
      body={
        props.searching
          ? t`Try another title.`
          : t`Publish a puzzle, or create one in this pack.`
      }
    />
  );
}

function Candidates(props: {
  readonly pack: Pick<
    ContentPackEditorViewProps,
    'candidates' | 'renderPreview' | 'addDisabled' | 'onAdd' | 'loadMore'
  >;
}): JSX.Element {
  const { t } = useLingui();
  const [query, setQuery] = createSignal('');
  const visible = createMemo(() => {
    const needle = query().trim().toLowerCase();
    const matches = props.pack.candidates.filter((entry) =>
      entry.title.toLowerCase().includes(needle)
    );
    return new Map(matches.map((entry) => [entry.id, entry]));
  });
  return (
    <Section purpose="preference">
      <Field
        meaning="search"
        label={t`Find a published puzzle`}
        placeholder={t`Search by title`}
        value={query()}
        onEdit={setQuery}
      />
      <Region purpose="candidates" name={t`Published puzzles`}>
        <Collection scope="topic">
          <Show
            when={visible().size > 0}
            fallback={<NoCandidates searching={query().trim() !== ''} />}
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
 * stay near its title; narrower, they follow the list. `ContentPackEditor`
 * wires it to the working pack.
 */
export function ContentPackEditorView(
  props: ContentPackEditorViewProps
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

function UnreadablePack(
  props: Pick<ContentPackEditorViewProps, 'onChooseCopy' | 'onReturnToLibrary'>
): JSX.Element {
  const { t } = useLingui();
  return (
    <Failure
      scope="section"
      title={t`This copy of the pack does not open`}
      body={
        props.onChooseCopy === undefined
          ? t`No earlier copy is kept. Your puzzles themselves are not affected.`
          : t`Your puzzles are not affected. Go back to an earlier copy to keep building.`
      }
      next={
        props.onChooseCopy === undefined
          ? {
              label: t`Return to puzzles`,
              onClick: () => props.onReturnToLibrary(),
            }
          : {
              label: t`Choose a copy`,
              onClick: props.onChooseCopy,
              dataSet: { testid: 'content-pack-choose-copy' },
            }
      }
    />
  );
}

function PackOrder(props: {
  readonly pack: Pick<
    ContentPackEditorViewProps,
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
              Solvers play them in this order. Open a puzzle to edit it; use its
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
