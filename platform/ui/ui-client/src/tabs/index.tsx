import { createSteadyEffect } from '@platform/clock-client/steady';
import {
  ScreenActivityContext,
  useScreenActive,
} from '@platform/solid-context-client/screen-activity';
import { componentId } from '@platform/ui-shared/component-id';
import {
  firstEnabledIndex,
  nextRovingIndex,
} from '@platform/ui-shared/roving-focus';
import type { JSX } from '@solidjs/web';
import {
  Tabs as SdkTabs,
  TabsList,
  TabsPanel,
  TabsTab,
} from '@ui-sdk/solid/tabs';
import {
  createMemo,
  createSignal,
  For,
  Show,
  untrack,
  useContext,
} from 'solid-js';
import { Badge } from '../badge/index';
import { spaced } from '../layout-classes';
import { useUiCue } from '../theme-context/index';
import { useLayoutMode } from '../use-layout-mode';
import { createTabVisibilityController, revealTab } from './tab-visibility';
import styles from './tabs.module.css';

export type TabItem<V extends string = string> = {
  readonly value: V;
  readonly label: string;
  readonly badge?: string | number | undefined;
  readonly disabled?: boolean | undefined;
  readonly testId?: string | undefined;
};

export type TabsProps<V extends string = string> = {
  items: readonly TabItem<V>[];
  /** The selected tab, when the caller owns it. */
  value?: V | undefined;
  /** First selected tab when uncontrolled. Default: the first enabled. */
  defaultValue?: V | undefined;
  onValueChange?: ((value: V) => void) | undefined;
  /**
   * Bound the selected panel to the remaining height for a nested scroller,
   * and end the tab row where that scroller's content ends.
   */
  fill?: boolean | undefined;
  /** The selected tab's panel. */
  children?: ((value: V) => JSX.Element) | undefined;
  /**
   * Render every tab's panel and hide the unselected ones, instead of
   * rendering only the selected one: a list keeps its loaded pages and
   * place when the person comes back to its tab.
   */
  keepMounted?: boolean | undefined;
  'aria-label'?: string | undefined;
  'aria-labelledby'?: string | undefined;
  /** Rendered as `data-testid`; each tab gets `<testId>-<value>`. */
  testId?: string | undefined;
};

const LIST_CLASS =
  'box flex-row shrink-0 overflow-x-auto scrollHideBar border-b border-border tabRow';

function tabClass(selected: boolean, equal: boolean): string {
  return spaced([
    'clickable flex-row items-center justify-center gap-ui-xs min-h-ui-control-md transition-colors disabled:opacity-disabled disabled:cursor-not-allowed',
    equal ? 'flex-1 px-ui-xs' : 'shrink-0 px-ui-lg',
    selected ? 'text-primary-strong' : 'text-text-secondary clickableTint',
  ]);
}

function SelectedRule(props: { selected: boolean }): JSX.Element {
  return (
    <span
      class={spaced([
        'absolute inset-x-2 bottom-0 border-b-3 rounded-full transition-colors',
        props.selected ? 'border-current' : 'border-transparent',
      ])}
      aria-hidden="true"
    />
  );
}

function firstTabValue<V extends string>(
  items: readonly TabItem<V>[]
): V | undefined {
  const index = firstEnabledIndex(items.map((item) => item.disabled === true));
  return index === null ? undefined : items[index]?.value;
}

function arrowKey(key: string, row: Element): string {
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return key;
  if (getComputedStyle(row).direction !== 'rtl') return key;
  return key === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft';
}

function onTabKeyDown(tab: HTMLElement, event: KeyboardEvent): void {
  if (
    event.defaultPrevented ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey
  )
    return;
  const list = tab.closest('[role="tablist"]');
  if (list === null) return;
  const tabs = Array.from(
    list.querySelectorAll<HTMLButtonElement>('[role="tab"]')
  );
  const next = nextRovingIndex({
    key: arrowKey(event.key, list),
    current: tabs.findIndex((tab) => tab === document.activeElement),
    disabled: tabs.map((tab) => tab.disabled),
    orientation: 'horizontal',
  });
  if (next === null) return;
  event.preventDefault();
  const target = tabs[next];
  target?.focus({ preventScroll: true });
  target?.click();
}

function tabTestId(
  item: TabItem,
  testId: string | undefined
): string | undefined {
  if (item.testId !== undefined) return item.testId;
  return testId === undefined ? undefined : `${testId}-${item.value}`;
}

function TabsTabItem<V extends string>(props: {
  item: TabItem<V>;
  selectedValue: V | undefined;
  equal: boolean;
  sliding: boolean;
  testId: string | undefined;
}): JSX.Element {
  const isSelected = (): boolean => props.item.value === props.selectedValue;
  return (
    <TabsTab
      value={props.item.value}
      class={tabClass(isSelected(), props.equal)}
      data-testid={tabTestId(props.item, props.testId)}
      data-component={componentId('Tab')}
      disabled={props.item.disabled === true}
      render={(attrs) => (
        <button {...attrs} disabled={props.item.disabled === true} />
      )}
      onClick={(event) => {
        if (isSelected()) revealTab(event.currentTarget);
      }}
      onFocus={(event) => revealTab(event.currentTarget)}
      onKeyDown={(event) => onTabKeyDown(event.currentTarget, event)}
    >
      <span class={['text textLabel text-inherit', styles['label']]}>
        {props.item.label}
      </span>
      <Show when={props.item.badge !== undefined}>
        <span class="box self-center">
          <Badge label={String(props.item.badge)} intent="neutral" size="sm" />
        </span>
      </Show>
      <SelectedRule selected={isSelected() && !props.sliding} />
    </TabsTab>
  );
}

function TabsPanelItem<V extends string>(props: {
  value: V;
  selectedValue: V | undefined;
  panelDir: 'forward' | 'backward' | undefined;
  keepMounted: boolean;
  fill: boolean;
  render: ((value: V) => JSX.Element) | undefined;
}): JSX.Element {
  const isSelected = (): boolean => props.value === props.selectedValue;
  const visited = createMemo<boolean>((was) => was === true || isSelected());
  const screen = useContext(ScreenActivityContext);
  const active = createMemo(() => isSelected() && (screen?.active() ?? true));
  const panel = { active, refresh: screen?.refresh };
  return (
    <TabsPanel
      keepMounted
      value={props.value}
      class={[
        'box focus-visible:outline-2 focus-visible:outline-focus-ring focus-visible:outline-offset-2',
        {
          'flex-1 min-h-0': props.fill,
          hidden: !isSelected(),
          tabPanelEnter: isSelected() && props.panelDir !== undefined,
        },
      ]}
      data-tab-dir={isSelected() ? props.panelDir : undefined}
      data-component={componentId('TabPanel')}
      tabindex={0}
    >
      <Show when={isSelected() || (props.keepMounted && visited())}>
        <ScreenActivityContext value={panel}>
          {props.render?.(props.value)}
        </ScreenActivityContext>
      </Show>
    </TabsPanel>
  );
}

function TabsTabItems<V extends string>(props: {
  items: readonly TabItem<V>[];
  selectedValue: V | undefined;
  equal: boolean;
  sliding: boolean;
  testId: string | undefined;
}): JSX.Element {
  return (
    <For each={props.items} keyed={(item) => item.value}>
      {(item) => (
        <TabsTabItem
          item={item()}
          selectedValue={props.selectedValue}
          equal={props.equal}
          sliding={props.sliding}
          testId={props.testId}
        />
      )}
    </For>
  );
}

const TAB_INDICATOR_INSET_PX = 8;

type TabIndicatorRect = {
  readonly left: number;
  readonly scaleX: number;
  readonly animate: boolean;
};

function measureTabIndicator(
  row: HTMLElement,
  index: number,
  animate: boolean
): TabIndicatorRect | null {
  if (index < 0) return null;
  const rowWidth = row.clientWidth;
  if (rowWidth <= 0) return null;
  const tab = row.querySelectorAll<HTMLElement>('[role="tab"]')[index];
  if (tab === undefined || tab.offsetWidth <= 0) return null;
  const inset = Math.min(TAB_INDICATOR_INSET_PX, tab.offsetWidth / 4);
  const barWidth = Math.max(0, tab.offsetWidth - inset * 2);
  if (barWidth <= 0) return null;
  return {
    left: tab.offsetLeft + inset,
    scaleX: barWidth / rowWidth,
    animate,
  };
}

function TabsIndicator(props: {
  readonly rect: TabIndicatorRect | null;
}): JSX.Element {
  return (
    <Show when={props.rect}>
      {(rect) => (
        <span
          class={styles['indicator']}
          data-slot="tab-indicator"
          data-animate={rect().animate ? 'true' : 'false'}
          aria-hidden="true"
          style={{
            transform: `translate3d(${rect().left}px, 0, 0) scaleX(${rect().scaleX})`,
          }}
        />
      )}
    </Show>
  );
}

function createTabRow<V extends string>(
  props: TabsProps<V>,
  selected: () => V | undefined
) {
  const active = useScreenActive();
  const [row, setRow] = createSignal<HTMLDivElement>();
  const [indicator, setIndicator] = createSignal<TabIndicatorRect | null>(null);
  const [panelDir, setPanelDir] = createSignal<
    'forward' | 'backward' | undefined
  >();
  let settledValue: V | undefined;
  let settledIndex = -1;
  let visibility: ReturnType<typeof createTabVisibilityController> | undefined;
  createSteadyEffect(
    () => (active() ? row() : undefined),
    (el) => {
      if (el === undefined) return undefined;
      const syncStatic = (): void => {
        const idx = untrack(() =>
          props.items.findIndex((item) => item.value === selected())
        );
        setIndicator(measureTabIndicator(el, idx, false));
      };
      const ctrl = createTabVisibilityController(el, syncStatic);
      visibility = ctrl;
      return () => {
        if (visibility === ctrl) visibility = undefined;
        ctrl.dispose();
      };
    }
  );
  createSteadyEffect(
    () =>
      active()
        ? {
            row: row(),
            index: props.items.findIndex((item) => item.value === selected()),
            value: selected(),
          }
        : undefined,
    (state) => {
      if (!state?.row) return;
      const { index } = state;
      const changed =
        settledValue !== undefined && settledValue !== state.value;
      if (
        changed &&
        settledIndex >= 0 &&
        index >= 0 &&
        index !== settledIndex
      ) {
        setPanelDir(index > settledIndex ? 'forward' : 'backward');
      }
      settledValue = state.value;
      settledIndex = index;
      setIndicator(measureTabIndicator(state.row, index, changed));
      visibility?.syncSelection(index);
    }
  );
  return { setRow, indicator, panelDir };
}

/**
 * `Tabs` -- sibling views of one place, one shown at a time (the WAI-ARIA
 * tabs pattern with automatic activation).
 *
 * - The tab list is one tab stop, the selected tab. ArrowLeft / ArrowRight
 *   move to the enabled tab in that direction (wrapping) and show it; Home and
 *   End jump to the first and last. Tab moves on into the panel.
 * - `value` + `onValueChange` control it; without `value` it keeps its own
 *   state from `defaultValue` (default: the first enabled tab).
 * - The panel is the `children` render prop, called with the selected value.
 *   Every tab has a panel element so `aria-controls` always resolves; only the
 *   selected one renders content, unless `keepMounted` keeps every panel
 *   rendered and hides the others.
 *
 * One look everywhere, with no variants: a hairline track under the row and
 * a 2px rule in the selected tab's accent color. Compact layouts share the width between the
 * tabs; wide layouts line them up from the leading edge. Long labels scroll
 * the row, keeping the selected tab in view. This is the only tab list in the design
 * system: a choice of value is a `SegmentedControl`, and primary navigation
 * is the app bar or bottom tab bar.
 *
 * @example
 * ```tsx
 * <Tabs
 *   aria-label={t`Profile`}
 *   items={[
 *     { value: 'games', label: t`Games`, badge: 12 },
 *     { value: 'friends', label: t`Friends` },
 *   ]}
 * >
 *   {(value) => <Switch><Match when={value === 'games'}>…</Match>…</Switch>}
 * </Tabs>
 * ```
 */
export function Tabs<V extends string = string>(
  props: TabsProps<V>
): JSX.Element {
  const mode = useLayoutMode();
  const cue = useUiCue();
  const [own, setOwn] = createSignal<V | undefined>();
  const selected = (): V | undefined =>
    props.value ?? own() ?? props.defaultValue ?? firstTabValue(props.items);
  const select = (value: V): void => {
    if (value === selected()) return;
    cue('tab');
    setOwn(() => value);
    props.onValueChange?.(value);
  };
  const { setRow, indicator, panelDir } = createTabRow(props, selected);
  return (
    <SdkTabs<V>
      value={selected() ?? null}
      onValueChange={(value) => {
        if (value !== null) select(value);
      }}
      aria-label={props['aria-label']}
      aria-labelledby={props['aria-labelledby']}
      class={['box gap-4', { 'flex-1 min-h-0': props.fill }]}
      data-testid={props.testId}
      data-component="Tabs"
    >
      <div class={['box shrink-0', { scrollAligned: props.fill }]}>
        <TabsList
          ref={setRow}
          class={[LIST_CLASS, styles['row']]}
          aria-orientation="horizontal"
          aria-label={props['aria-label']}
          aria-labelledby={props['aria-labelledby']}
        >
          <TabsTabItems
            items={props.items}
            selectedValue={selected()}
            equal={mode() === 'compact'}
            sliding={indicator() !== null}
            testId={props.testId}
          />
          <TabsIndicator rect={indicator()} />
        </TabsList>
      </div>
      <For each={props.items.map((item) => item.value)}>
        {(value) => (
          <TabsPanelItem
            value={value}
            selectedValue={selected()}
            panelDir={panelDir()}
            keepMounted={props.keepMounted === true}
            fill={props.fill === true}
            render={props.children}
          />
        )}
      </For>
    </SdkTabs>
  );
}
