import type { LocalizedString } from '@pkgs/i18n-shared-ts/localized-string';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { useContentEdgePadding } from '@pkgs/ui-root-client-ts/content-edge-padding';
import {
  type ScreenRefreshHandler,
  useScreenRefresh,
} from '@pkgs/ui-root-client-ts/pull-to-refresh';
import { ScrollView } from '@pkgs/ui-root-client-ts/scroll-view';
import type { CatalogItem } from '@pkgs/ui-root-shared-ts/catalog-item';
import { filterCatalogItems } from '@pkgs/ui-root-shared-ts/catalog-item';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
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
