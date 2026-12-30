import { BooksArt, PuzzleArt } from '@platform/ui-client/illustration';
import { InlineVirtualList } from '@platform/ui-client/inline-virtual-list';
import {
  PreviewCard,
  PreviewCardGrid,
} from '@platform/ui-client/preview-card-grid';
import { PreviewThumbnail } from '@platform/ui-client/preview-thumbnail';
import { useDrawingTurn } from '@platform/ui-client/screen-slot';
import { StackVertical } from '@platform/ui-client/stack';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, For, Show } from 'solid-js';

import {
  libraryPlan,
  PUBLICATION_GAP,
  type PublicationStanding,
  publicationPolicy,
  publicationsExtent,
} from './listing-policy';

export type PublicationKind = 'puzzle' | 'pack';

type Work = {
  id: string;
  title: string;
  preview?: string | undefined;
  kind?: PublicationKind;
};
type PublicationSource = {
  onPreviewLabel?: ((label: string | undefined) => void) | undefined;
  kind: PublicationKind;
  preview: string | undefined;
  renderPreview: ((definition: string) => JSX.Element) | undefined;
};
function PublicationBoard(props: {
  definition: string;
  render: (definition: string) => JSX.Element;
}): JSX.Element {
  const turn = useDrawingTurn();
  return <Show when={turn()}>{props.render(props.definition)}</Show>;
}

export function Publication(
  props: PublicationSource & { purpose: keyof typeof publicationPolicy }
): JSX.Element {
  const definition = createMemo(() => props.preview ?? '');
  const board = () => (definition() === '' ? undefined : props.renderPreview);
  return (
    <PreviewThumbnail
      size={publicationPolicy[props.purpose]}
      onLabel={props.onPreviewLabel}
      stacked={props.kind === 'pack'}
      dataSet={{ testid: 'content-thumbnail', kind: props.kind }}
    >
      <Show
        when={board()}
        fallback={
          <Show
            when={props.kind === 'pack'}
            fallback={<PuzzleArt size="3xl" />}
          >
            <BooksArt size="3xl" />
          </Show>
        }
      >
        {(render) => (
          <PublicationBoard definition={definition()} render={render()} />
        )}
      </Show>
    </PreviewThumbnail>
  );
}

type LibraryProps<T extends Work> = {
  purpose: keyof typeof libraryPlan;
  title: JSX.Element;
  note?: JSX.Element;
  items: readonly T[];
  defaultTitle: string;
  renderPreview: PublicationSource['renderPreview'];
  describe: (entry: T) => JSX.Element;
  progress?: (entry: T) => JSX.Element;
  onOpen: (id: string) => void;
  testId: (id: string) => string;
};

const GROUP_SIZE = 6;
const PREVIEW_ROW_EXTENT = 96;

export function Catalogue<T>(props: {
  readonly items: readonly T[];
  readonly standing?: ((item: T) => PublicationStanding) | undefined;
  readonly children: (
    items: Accessor<readonly T[]>,
    first: boolean,
    last: Accessor<boolean>
  ) => JSX.Element;
}): JSX.Element {
  const count = createMemo(() => Math.ceil(props.items.length / GROUP_SIZE));
  const groups = createMemo(() => {
    const ends: number[] = [];
    for (let index = 1; index <= count(); index++) {
      ends.push(index * GROUP_SIZE);
    }
    return ends;
  });
  const estimate = createMemo(() => {
    const items = props.items;
    const standing = props.standing;
    return (index: number) => {
      const end = (index + 1) * GROUP_SIZE;
      const group = items.slice(end - GROUP_SIZE, end);
      if (standing === undefined) return group.length * PREVIEW_ROW_EXTENT;
      const space = end < items.length ? PUBLICATION_GAP : 0;
      return publicationsExtent(group.map(standing)) + space;
    };
  });
  return (
    <InlineVirtualList
      items={groups()}
      keyExtractor={String}
      estimateSize={estimate()}
      overscan={1}
      renderItem={(end) => {
        const items = createMemo(() =>
          props.items.slice(end - GROUP_SIZE, end)
        );
        const last = () => end >= props.items.length;
        return (
          <StackVertical paddingBottom={last() ? 'none' : 'sm'}>
            {props.children(items, end === GROUP_SIZE, last)}
          </StackVertical>
        );
      }}
    />
  );
}

/** Retain each record's focus and board while synchronisation replaces its data. */
export function Library<T extends Work>(props: LibraryProps<T>): JSX.Element {
  return (
    <Show when={props.items.length > 0}>
      <Catalogue items={props.items}>
        {(items, first, last) => (
          <PreviewCardGrid
            title={first ? props.title : undefined}
            footer={last() ? props.note : undefined}
            layout={libraryPlan[props.purpose]}
          >
            <For each={items()} keyed={(entry) => entry.id}>
              {(entry) => {
                const caption = createMemo(() => props.describe(entry()));
                const progress = createMemo(() => props.progress?.(entry()));
                return (
                  <PreviewCard
                    picture={
                      <Publication
                        purpose="library"
                        kind={entry().kind ?? 'puzzle'}
                        preview={entry().preview}
                        renderPreview={props.renderPreview}
                      />
                    }
                    title={entry().title || props.defaultTitle}
                    caption={caption()}
                    meta={progress()}
                    onClick={() => props.onOpen(entry().id)}
                    dataSet={{ testid: props.testId(entry().id) }}
                  />
                );
              }}
            </For>
          </PreviewCardGrid>
        )}
      </Catalogue>
    </Show>
  );
}
