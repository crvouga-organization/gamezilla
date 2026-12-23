import { BooksArt, PuzzleArt } from '@pkgs/ui-root-client-ts/illustration';
import {
  PreviewCard,
  PreviewCardGrid,
} from '@pkgs/ui-root-client-ts/preview-card-grid';
import { PreviewThumbnail } from '@pkgs/ui-root-client-ts/preview-thumbnail';
import { useDrawingTurn } from '@pkgs/ui-root-client-ts/screen-slot';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';

import { libraryPlan, publicationPolicy } from './listing-policy';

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

/** Retain each record's focus and board while synchronisation replaces its data. */
export function Library<T extends Work>(props: LibraryProps<T>): JSX.Element {
  const entries = createMemo(
    () => new Map(props.items.map((item) => [item.id, item]))
  );
  return (
    <Show when={props.items.length > 0}>
      <PreviewCardGrid
        title={props.title}
        footer={props.note}
        layout={libraryPlan[props.purpose]}
      >
        <For each={Array.from(entries().keys())}>
          {(id) => {
            const entry = createMemo(() => entries().get(id));
            const caption = createMemo(() => {
              const item = entry();
              return item && props.describe(item);
            });
            const progress = createMemo(() => {
              const item = entry();
              return item && props.progress?.(item);
            });
            const title = createMemo(() => {
              const value = entry()?.title;
              return value !== undefined && value !== ''
                ? value
                : props.defaultTitle;
            });
            return (
              <PreviewCard
                picture={
                  <Publication
                    purpose="library"
                    kind={entry()?.kind ?? 'puzzle'}
                    preview={entry()?.preview}
                    renderPreview={props.renderPreview}
                  />
                }
                title={title()}
                caption={caption()}
                meta={progress()}
                onClick={() => props.onOpen(id)}
                dataSet={{ testid: props.testId(id) }}
              />
            );
          }}
        </For>
      </PreviewCardGrid>
    </Show>
  );
}
