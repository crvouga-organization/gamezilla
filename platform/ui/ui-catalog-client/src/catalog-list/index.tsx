import type { LocalizedString } from '@platform/i18n-shared/localized-string';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { useContentEdgePadding } from '@platform/ui-client/content-edge-padding';
import {
  type ScreenRefreshHandler,
  useScreenRefresh,
} from '@platform/ui-client/pull-to-refresh';
import { ScrollView } from '@platform/ui-client/scroll-view';
import type { CatalogItem } from '@platform/ui-shared/catalog-item';
import { filterCatalogItems } from '@platform/ui-shared/catalog-item';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import { CatalogListRows } from '../catalog-list-rows/index';
import { CatalogListSearch } from '../catalog-list-search/index';

export type CatalogListProps = {
  items: readonly CatalogItem[];
  onSelect: (id: string) => void;
  searchPlaceholder?: LocalizedString | undefined;
  query: string;
  search: (query: string) => void;
  /** Override pull-to-refresh, or pass `false` to disable. */
  onRefresh?: ScreenRefreshHandler | false | undefined;
};

/** Browse the catalog with the supplied filters and selection. */
export function CatalogList(props: CatalogListProps): JSX.Element {
  const { t } = useLingui();
  const edge = useContentEdgePadding();
  const screenRefresh = useScreenRefresh();
  const refresh = (): ScreenRefreshHandler | undefined =>
    props.onRefresh === false
      ? undefined
      : (props.onRefresh ?? screenRefresh());
  const filtered = createMemo(() =>
    filterCatalogItems(props.items, props.query)
  );
  const bleed = () => edge !== null;

  return (
    <div
      class={['box flex-1 min-h-0 gap-3', { 'p-4': !bleed() }]}
      {...dataAttrs({ component: 'CatalogList' })}
    >
      <CatalogListSearch
        value={props.query}
        onChangeText={props.search}
        placeholder={props.searchPlaceholder ?? t`Search…`}
      />
      <ScrollView
        grow
        flushEdge={bleed()}
        gap="xl"
        paddingBottom="3xl"
        onRefresh={refresh()}
      >
        <CatalogListRows items={filtered()} onSelect={props.onSelect} />
      </ScrollView>
    </div>
  );
}
