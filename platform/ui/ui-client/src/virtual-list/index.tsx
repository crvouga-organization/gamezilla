import { createSteadyEffect } from '@platform/clock-client/steady';
import { ariaBoolean } from '@platform/ui-shared/aria-boolean';
import { componentDataAttrs } from '@platform/ui-shared/component-id';
import type { VirtualListViewport } from '@platform/ui-shared/virtual-list-types';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, For, Show, untrack } from 'solid-js';
import { useContentEdgePadding } from '../content-edge-padding/index';
import { spaced } from '../layout-classes';
import {
  type PullToRefreshHandle,
  PullToRefreshIndicator,
  pullToRefreshStyles,
  usePullToRefresh,
} from '../pull-to-refresh/index';
import { useScreenActive } from '../screen-focus/index';
import type { ScrollFrameProps } from '../scroll-frame';
import { scrollFlush, scrollFrameClass, scrollHandlers } from '../scroll-frame';
import { useTestViewport } from '../test-viewport/index';
import styles from './virtual-list.module.css';
import {
  createListVirtualizer,
  type ListVirtualizer,
  useActiveList,
  type VirtualItem,
} from './virtualizer';

export type VirtualListProps<ItemT> = ScrollFrameProps & {
  items: readonly ItemT[];
  /** Stable key per item (used for row identity + measurement cache). */
  keyExtractor: (item: ItemT, index: number) => string;
  renderItem: (item: ItemT, index: number) => JSX.Element;
  /** Estimated row height in px. Defaults to 56. */
  estimateSize?: number | ((index: number) => number) | undefined;
  /** Rows rendered outside the viewport on each side. Defaults to 8. */
  overscan?: number | undefined;
  /** Gap between rows in px. */
  gap?: number | undefined;
  /** Rendered above the rows (scrolls with them). */
  header?: JSX.Element | undefined;
  /** Rendered below the rows (scrolls with them). */
  footer?: JSX.Element | undefined;
  /** Rendered instead of rows when `items` is empty. */
  empty?: JSX.Element | undefined;
  /**
   * Draw the rows as one panel: the surface tone inside one hairline at
   * the card radius, hairlines between rows (the `MenuList` look), so a
   * long collection reads as one group like every other list.
   */
  panel?: boolean | undefined;
  /**
   * Draw the rows as several panels, one per group (a day of an inbox):
   * say where each row sits. A `heading` row above a group stays unpainted;
   * `first`, `middle`, `last` and `only` rows share their group's panel,
   * with hairlines between them. Takes the place of `panel`.
   */
  panelGroups?:
    | ((item: ItemT, index: number) => VirtualListPanelPlace)
    | undefined;
  /**
   * Fixed scroller size for environments without layout (tests). When set the
   * scroller box is not observed.
   */
  fixedViewport?: VirtualListViewport | undefined;
  /** A `listbox` that allows more than one selected option. */
  'aria-multiselectable'?: boolean | undefined;
};

export type VirtualListPanelPlace =
  | 'heading'
  | 'first'
  | 'middle'
  | 'last'
  | 'only';

const DEFAULT_ESTIMATE = 56;
const PANEL_BORDER_PX = 2;

export type VirtualRowsProps<ItemT> = {
  virtualizer: ListVirtualizer;
  items: readonly ItemT[];
  renderItem: (item: ItemT, index: Accessor<number>) => JSX.Element;
  panel: boolean;
  panelGroups:
    | ((item: ItemT, index: number) => VirtualListPanelPlace)
    | undefined;
  /**
   * Where the rows' own box starts in the virtualizer's coordinates (its
   * scroll margin): rows sit at `start - origin` inside the list.
   */
  origin?: (() => number) | undefined;
};

function rowPanel<ItemT>(
  props: VirtualRowsProps<ItemT>,
  row: ItemT,
  index: number
): { readonly class: string | undefined; readonly place: string | undefined } {
  const groups = props.panelGroups;
  if (groups === undefined) {
    return { class: props.panel ? 'panelItem' : undefined, place: undefined };
  }
  const place = groups(row, index);
  return {
    class: place === 'heading' ? undefined : styles['segment'],
    place,
  };
}

function VirtualRow<ItemT>(props: {
  rows: VirtualRowsProps<ItemT>;
  item: VirtualItem;
}): JSX.Element {
  const index = createMemo(() => props.item.index);
  const data = createMemo(() => props.rows.items[index()]);
  return (
    <Show when={data()} keyed>
      {(row) => {
        const panel = createMemo(() => rowPanel(props.rows, row, index()));
        return (
          <div
            role="listitem"
            aria-posinset={index() + 1}
            aria-setsize={props.rows.items.length}
            onFocusIn={() => props.rows.virtualizer.focus(index())}
            onFocusOut={() => props.rows.virtualizer.focus(null)}
            class={panel().class}
            data-panel-place={panel().place}
            data-index={index()}
            ref={(el) =>
              queueMicrotask(() => props.rows.virtualizer.measureElement(el))
            }
            style={{
              position: 'absolute',
              top: '0',
              left: '0',
              width: '100%',
              transform: `translateY(${props.item.start - (props.rows.origin?.() ?? 0)}px)`,
            }}
          >
            {props.rows.renderItem(row, index)}
          </div>
        );
      }}
    </Show>
  );
}

/** The positioned rows of a virtualized list, sized to the whole list. */
export function VirtualRows<ItemT>(
  props: VirtualRowsProps<ItemT>
): JSX.Element {
  const outerPanel = (): boolean =>
    props.panel && props.panelGroups === undefined;
  return (
    <div
      role="list"
      class={outerPanel() ? 'panel' : undefined}
      style={{
        height: `${props.virtualizer.totalSize() + (outerPanel() ? PANEL_BORDER_PX : 0)}px`,
        position: 'relative',
        width: '100%',
      }}
    >
      <For each={props.virtualizer.items()} keyed={(item) => item.key}>
        {(item) => <VirtualRow rows={props} item={item()} />}
      </For>
    </div>
  );
}

type ListLocal<ItemT> = Pick<
  VirtualListProps<ItemT>,
  | 'items'
  | 'keyExtractor'
  | 'estimateSize'
  | 'overscan'
  | 'gap'
  | 'fixedViewport'
>;

function createVirtualizer<ItemT>(
  local: ListLocal<ItemT>,
  getScrollElement: () => HTMLDivElement | null,
  testViewport: VirtualListViewport | null
): ListVirtualizer {
  const fixed = untrack(() => local.fixedViewport ?? testViewport);
  return createListVirtualizer(() => {
    const items = local.items;
    const keyOf = local.keyExtractor;
    const sized = local.estimateSize;
    return {
      count: items.length,
      overscan: local.overscan ?? 8,
      gap: local.gap ?? 0,
      getScrollElement,
      estimateSize: (index: number): number =>
        typeof sized === 'function'
          ? sized(index)
          : (sized ?? DEFAULT_ESTIMATE),
      getItemKey: (index) => {
        const item = items[index];
        return item === undefined ? index : keyOf(item, index);
      },
      ...(fixed === null
        ? {}
        : {
            initialRect: fixed,
            observeElementRect: (_instance, cb) => {
              cb(fixed);
            },
          }),
    };
  });
}

function fixedScrollerStyle(
  fixedHeight: number | undefined
): JSX.CSSProperties | undefined {
  return fixedHeight === undefined ? undefined : { height: `${fixedHeight}px` };
}

function useActiveScrollRestore(
  active: Accessor<boolean>,
  getScroller: () => HTMLDivElement | undefined
): () => void {
  let lastTop = 0;
  createSteadyEffect(active, (isActive) => {
    const scroller = getScroller();
    if (isActive && scroller !== undefined && lastTop > 0) {
      scroller.scrollTop = lastTop;
    }
  });
  return () => {
    const scroller = getScroller();
    if (active() && scroller !== undefined) {
      lastTop = scroller.scrollTop;
    }
  };
}

function VirtualListContent<ItemT>(props: {
  contentClass: string | undefined;
  virtualizer: ListVirtualizer;
  list: VirtualListProps<ItemT>;
  pull: PullToRefreshHandle;
}): JSX.Element {
  return (
    <div
      class={spaced([
        'scrollContent',
        props.pull.visible() ? pullToRefreshStyles['content'] : undefined,
        props.contentClass,
      ])}
      style={props.pull.contentStyle()}
      {...props.pull.contentAttrs()}
      data-component="VirtualListContent"
    >
      {props.list.header}
      <Show when={props.list.items.length > 0} fallback={props.list.empty}>
        <VirtualRows
          virtualizer={props.virtualizer}
          items={props.list.items}
          renderItem={(row, index) => props.list.renderItem(row, index())}
          panel={props.list.panel === true}
          panelGroups={props.list.panelGroups}
        />
      </Show>
      {props.list.footer}
    </div>
  );
}

function VirtualListFlushFrame(props: {
  readonly wrapperClass: string | undefined;
  readonly wrapperStyle: JSX.CSSProperties | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <Show when={props.wrapperClass} fallback={props.children}>
      {(wrapperClass) => (
        <div class={wrapperClass()} style={props.wrapperStyle}>
          {props.children}
        </div>
      )}
    </Show>
  );
}

function VirtualListHost<ItemT>(props: {
  readonly list: VirtualListProps<ItemT>;
  readonly virtualizer: ListVirtualizer;
  readonly pull: PullToRefreshHandle;
  readonly pullEnabled: boolean;
  readonly contentClass: string | undefined;
  readonly fixedHeight: number | undefined;
  readonly setScroller: (el: HTMLDivElement) => void;
  readonly onScroll: () => void;
}): JSX.Element {
  return (
    <div
      ref={(el) => {
        props.setScroller(el);
        props.pull.ref(el);
        props.list.ref?.(el);
      }}
      class={spaced([
        'scroll',
        props.pullEnabled ? pullToRefreshStyles['host'] : undefined,
        scrollFrameClass(props.list),
      ])}
      style={fixedScrollerStyle(props.fixedHeight)}
      {...componentDataAttrs('VirtualList', props.list.dataSet)}
      {...props.pull.hostAttrs()}
      id={props.list.id}
      role={props.list.role}
      aria-label={props.list['aria-label']}
      aria-labelledby={props.list['aria-labelledby']}
      aria-multiselectable={ariaBoolean(props.list['aria-multiselectable'])}
      tabindex={props.list.tabIndex ?? 0}
      {...scrollHandlers(props.list)}
      onScroll={(event) => {
        props.onScroll();
        props.list.onScroll?.(event);
      }}
    >
      <PullToRefreshIndicator
        phase={props.pull.phase()}
        distance={props.pull.distance()}
        progress={props.pull.progress()}
        armed={props.pull.armed()}
      />
      <VirtualListContent
        contentClass={props.contentClass}
        virtualizer={props.virtualizer}
        list={props.list}
        pull={props.pull}
      />
    </div>
  );
}

/**
 * `VirtualList` -- windowed vertical list over `@tanstack/virtual-core`.
 *
 * Only rows inside the viewport (plus overscan) touch the DOM. Rows are
 * measured after paint so variable heights work; pass `estimateSize` close to
 * the common row height to minimise scroll jumps. Inside a padded shell the
 * scroller bleeds under the shell edge padding like `ScrollView`. Pass
 * `onRefresh` to enable pull-to-refresh.
 */
export function VirtualList<ItemT>(
  input: VirtualListProps<ItemT>
): JSX.Element {
  const props = useActiveList(input);
  const edge = useContentEdgePadding();
  const active = useScreenActive();
  let scroller: HTMLDivElement | undefined;
  const recordScroll = useActiveScrollRestore(active, () => scroller);
  const testViewport = useTestViewport();
  const virtualizer = createVirtualizer(
    props,
    () => scroller ?? null,
    testViewport
  );
  const pullEnabled = (): boolean => props.onRefresh !== undefined;
  const pull = usePullToRefresh({
    onRefresh: () => props.onRefresh,
    enabled: pullEnabled,
  });
  const flush = () => scrollFlush(edge, props);
  const fixedHeight = untrack(() => props.fixedViewport?.height);
  return (
    <VirtualListFlushFrame
      wrapperClass={flush().wrapperClass}
      wrapperStyle={flush().wrapperStyle}
    >
      <VirtualListHost
        list={props}
        virtualizer={virtualizer}
        pull={pull}
        pullEnabled={pullEnabled()}
        contentClass={flush().contentClass}
        fixedHeight={fixedHeight}
        setScroller={(el) => {
          scroller = el;
        }}
        onScroll={recordScroll}
      />
    </VirtualListFlushFrame>
  );
}
