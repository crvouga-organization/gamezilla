import type { LocalizedString } from '@pkgs/i18n-shared-ts/localized-string';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  CONTENT_EDGE_PADDING_STEP,
  useContentEdgePadding,
} from '@pkgs/ui-root-client-ts/content-edge-padding';
import { ScreenLargeTitle } from '@pkgs/ui-root-client-ts/screen-large-title';
import { useScreenTitleContext } from '@pkgs/ui-root-client-ts/screen-title-context';
import { ScrollView } from '@pkgs/ui-root-client-ts/scroll-view';
import { useScreenTitleScroll } from '@pkgs/ui-root-client-ts/use-screen-title-scroll';
import type { CatalogItem } from '@pkgs/ui-root-shared-ts/catalog-item';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import { Empty } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { createSignal, Match, Show, Switch } from 'solid-js';
import { CatalogDetailNav } from '../catalog-detail-nav/index';
import { CatalogList } from '../catalog-list/index';

export type { CatalogItem };

type Browse = {
  purpose: 'find';
  onSelect: (id: string) => void;
  searchPlaceholder?: LocalizedString | undefined;
};
type ReadEntry = {
  purpose: 'read';
  currentId: string;
  onNavigate?: ((id: string) => void) | undefined;
  title?: string | undefined;
  children: JSX.Element;
};
type Traverse = {
  purpose: 'traverse';
  currentId: string;
  onNavigate: (id: string) => void;
};
type Index = { items: readonly CatalogItem[] };

/** Searches grouped entries, displays a selected item or visits its neighbours in reading order. */
export function Catalog(
  props: Index & (Browse | ReadEntry | Traverse)
): JSX.Element {
  const [query, setQuery] = createSignal('');
  return (
    <Switch>
      <Match when={props.purpose === 'find' && props} keyed>
        {(index) => (
          <CatalogList
            items={index.items}
            query={query()}
            search={setQuery}
            onSelect={index.onSelect}
            searchPlaceholder={index.searchPlaceholder}
          />
        )}
      </Match>
      <Match when={props.purpose === 'traverse' && props} keyed>
        {(route) => (
          <CatalogDetailNav
            items={route.items}
            currentId={route.currentId}
            onNavigate={route.onNavigate}
          />
        )}
      </Match>
      <Match when={props.purpose === 'read' && props} keyed>
        {(selection) => <CatalogEntry selection={selection} />}
      </Match>
    </Switch>
  );
}

function CatalogEntry(props: { selection: Index & ReadEntry }): JSX.Element {
  const titleScroll = useScreenTitleContext()
    ? useScreenTitleScroll()
    : undefined;
  const { t } = useLingui();
  const known = () =>
    props.selection.items.some((i) => i.id === props.selection.currentId);
  const edge = useContentEdgePadding();
  const bleed = () => edge !== null;
  const notFoundBody = () => {
    const id = props.selection.currentId;
    return t`No catalog entry for "${id}".`;
  };

  return (
    <div
      class="box flex-1 min-h-0"
      {...dataAttrs({ component: 'CatalogDetail' })}
    >
      <Show
        when={known()}
        fallback={
          <Empty scope="page" title={t`Item not found`} body={notFoundBody()} />
        }
      >
        <ScrollView
          grow
          flushEdge={bleed()}
          paddingBottom="3xl"
          paddingX={bleed() ? undefined : 'lg'}
          paddingTop={
            !bleed() && props.selection.title === undefined ? 'lg' : undefined
          }
          onScroll={titleScroll?.onScroll}
        >
          <Show when={props.selection.title !== undefined}>
            <ScreenLargeTitle label={props.selection.title} />
          </Show>
          {props.selection.children}
        </ScrollView>
        <Show when={props.selection.onNavigate}>
          {(onNavigate) => (
            <CatalogDetailBottomBar
              items={props.selection.items}
              currentId={props.selection.currentId}
              onNavigate={onNavigate()}
              screenBodyBleed={bleed()}
            />
          )}
        </Show>
      </Show>
    </div>
  );
}

function CatalogDetailBottomBar(props: {
  items: readonly CatalogItem[];
  currentId: string;
  onNavigate: (id: string) => void;
  screenBodyBleed: boolean;
}): JSX.Element {
  const edge = useContentEdgePadding();
  const step = () =>
    props.screenBodyBleed && edge !== null
      ? edge.horizontalStep
      : CONTENT_EDGE_PADDING_STEP;
  const flush = () => props.screenBodyBleed && edge !== null && step() !== 0;

  return (
    <div
      class="box border-border border-t py-1"
      style={{
        ...(flush()
          ? {
              'margin-left': `${-step() * 4}px`,
              'margin-right': `${-step() * 4}px`,
            }
          : {}),
        'padding-left': `${step() * 4}px`,
        'padding-right': `${step() * 4}px`,
      }}
    >
      <CatalogDetailNav
        items={props.items}
        currentId={props.currentId}
        onNavigate={props.onNavigate}
      />
    </div>
  );
}
