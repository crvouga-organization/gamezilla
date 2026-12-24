import { useLingui } from '@platform/lingui-solid-client/macro';
import type { CatalogItem } from '@platform/ui-shared/catalog-item';
import { groupCatalogItems } from '@platform/ui-shared/catalog-item';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';

export type CatalogListRowsProps = {
  items: readonly CatalogItem[];
  onSelect: (id: string) => void;
};

/**
 * Category-grouped rows for {@link CatalogList}: the settings idiom, one
 * {@link MenuSection} (caption title, hairline panel) of {@link MenuRow}s
 * per category.
 */
export function CatalogListRows(props: CatalogListRowsProps): JSX.Element {
  const { t } = useLingui();
  const groups = createMemo(() => groupCatalogItems(props.items));
  return (
    <Show
      when={props.items.length > 0}
      fallback={
        <Empty
          scope="section"
          title={t`No matching items`}
          body={t`Try a different search term.`}
        />
      }
    >
      <For each={groups()}>
        {(group) => (
          <CatalogGroupBlock
            category={group.category}
            items={group.items}
            onSelect={props.onSelect}
          />
        )}
      </For>
    </Show>
  );
}

function CatalogGroupBlock(props: {
  category: string | null;
  items: readonly CatalogItem[];
  onSelect: (id: string) => void;
}): JSX.Element {
  return (
    <Collection scope="topic" title={props.category ?? undefined}>
      <For each={props.items}>
        {(item) => (
          <Entry
            behavior="open"
            title={item.label}
            run={() => props.onSelect(item.id)}
          />
        )}
      </For>
    </Collection>
  );
}
