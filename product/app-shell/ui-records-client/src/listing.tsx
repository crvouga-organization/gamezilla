import { InlineVirtualList } from '@platform/ui-client/inline-virtual-list';
import { List } from '@platform/ui-client/list';
import { ScreenBodyVirtualList } from '@platform/ui-client/screen-body-virtual-list';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, For, Show, untrack } from 'solid-js';
import { membershipAt, recordEstimate } from './listing-policy';

export function RecordList<T>(props: {
  readonly items: readonly T[];
  readonly identify: (item: T) => string;
  readonly testId?: string;
  readonly children: (
    row: Accessor<NonNullable<T>>,
    index: number
  ) => JSX.Element;
}): JSX.Element {
  const ids = createMemo(() => props.items.map(props.identify));
  return (
    <InlineVirtualList
      items={ids()}
      keyExtractor={(id) => id}
      estimateSize={recordEstimate('records')}
      dataSet={
        props.testId === undefined ? undefined : { testid: props.testId }
      }
      panel
      renderItem={(_, position) => {
        const index = position();
        return (
          <Show when={props.items[index]}>
            {(item) => props.children(item, index)}
          </Show>
        );
      }}
    />
  );
}

type EntriesProps<T> = {
  readonly items: readonly T[];
  readonly describe: (item: T) => JSX.Element;
} & (
  | { readonly purpose: 'access' }
  | { readonly purpose: 'activity'; readonly identify: (item: T) => string }
  | {
      readonly purpose: 'search';
      readonly identify: (item: T) => string;
      readonly testId: string;
    }
  | {
      readonly purpose: 'friends' | 'inbox';
      readonly identify: (item: T) => string;
      readonly isRecord: (item: T) => boolean;
    }
);

/** Present the records for the declared purpose using their stable identities. */
export function Entries<T>(props: EntriesProps<T>): JSX.Element {
  return untrack(() => {
    if (props.purpose === 'access')
      return (
        <List>
          <For each={props.items}>{props.describe}</For>
        </List>
      );
    const estimate = recordEstimate(props.purpose);
    if (props.purpose === 'activity')
      return (
        <InlineVirtualList
          items={props.items}
          keyExtractor={props.identify}
          estimateSize={estimate}
          panel
          renderItem={props.describe}
        />
      );
    if (props.purpose === 'search')
      return (
        <InlineVirtualList
          dataSet={{ testid: props.testId, sensitive: 'true' }}
          items={props.items}
          keyExtractor={props.identify}
          estimateSize={estimate}
          panel
          renderItem={props.describe}
        />
      );
    const groups = (_: T, index: number) =>
      membershipAt(props.items, index, props.isRecord);
    if (props.purpose === 'inbox')
      return (
        <InlineVirtualList
          items={props.items}
          keyExtractor={props.identify}
          estimateSize={estimate}
          panelGroups={groups}
          renderItem={props.describe}
        />
      );
    return (
      <ScreenBodyVirtualList
        items={props.items}
        keyExtractor={props.identify}
        estimateSize={estimate}
        panelGroups={groups}
        renderItem={props.describe}
      />
    );
  });
}

import {
  ListEndLoader,
  ListEndReserve,
} from '@platform/ui-client/list-end-loader';
/** Request the next set of records when more are available. */
export function Continuation(props: {
  readonly page: { hasMore: () => boolean; more: () => void };
  readonly loadedCount: number;
  readonly syncing?: boolean | undefined;
  readonly label: string;
  readonly testId?: string;
  readonly reserveTestId?: string | undefined;
}): JSX.Element {
  const pending = () => props.page.hasMore() || props.syncing === true;
  return (
    <Show
      when={pending()}
      fallback={
        <Show when={props.reserveTestId !== undefined}>
          <ListEndReserve
            dataSet={
              props.reserveTestId === undefined
                ? undefined
                : { testid: props.reserveTestId }
            }
          />
        </Show>
      }
    >
      <ListEndLoader
        loadedCount={props.loadedCount}
        onReach={() => props.page.more()}
        label={props.label}
        dataSet={
          props.testId === undefined ? undefined : { testid: props.testId }
        }
      />
    </Show>
  );
}
