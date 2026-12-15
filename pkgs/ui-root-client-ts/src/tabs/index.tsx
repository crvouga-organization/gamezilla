import { componentId } from '@pkgs/ui-root-shared-ts/component-id';
import {
  firstEnabledIndex,
  nextRovingIndex,
} from '@pkgs/ui-root-shared-ts/roving-focus';
import type { JSX } from '@solidjs/web';
import {
  Tabs as SdkTabs,
  TabsList,
  TabsPanel,
  TabsTab,
} from '@ui-sdk/solid/tabs';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { Badge } from '../badge/index';
import { spaced } from '../layout-classes';
import { useUiCue } from '../theme-context/index';
import { useLayoutMode } from '../use-layout-mode';

export type TabItem<V extends string = string> = {
  readonly value: V;
  readonly label: string;
  readonly badge?: string | number | undefined;
  readonly disabled?: boolean | undefined;
};

export type TabsVariant = 'underline' | 'pill';

export type TabsProps<V extends string = string> = {
  items: readonly TabItem<V>[];
  /** The selected tab, when the caller owns it. */
  value?: V | undefined;
  /** First selected tab when uncontrolled. Default: the first enabled. */
  defaultValue?: V | undefined;
  onValueChange?: ((value: V) => void) | undefined;
  /** Default `underline`. */
  variant?: TabsVariant | undefined;
  /** Bound the selected panel to the remaining height for a nested scroller. */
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

type TabLook = { readonly list: string; readonly tab: string };

const LOOK: Readonly<Record<TabsVariant, TabLook>> = {
  underline: {
    list: 'box flex-row shrink-0 overflow-x-auto scrollHideBar border-b border-border',
    tab: 'min-h-ui-control-lg',
  },
  pill: {
    list: 'box flex-row shrink-0 overflow-x-auto scrollHideBar gap-ui-xs p-ui-xs rounded-full bg-surface-muted',
    tab: 'min-h-ui-control-sm rounded-full border',
  },
};

function tabPadding(variant: TabsVariant, equal: boolean): string {
  if (!equal) return 'shrink-0 px-ui-lg';
  const inset = variant === 'underline' ? 'px-ui-xs' : 'px-ui-sm';
  return `flex-1 min-w-max ${inset}`;
}

function tabClass(
  variant: TabsVariant,
  selected: boolean,
  equal: boolean
): string {
  return spaced([
    'clickable flex-row items-center justify-center gap-ui-xs transition-colors disabled:opacity-disabled disabled:cursor-not-allowed',
    LOOK[variant].tab,
    tabPadding(variant, equal),
    selected ? 'text-text' : 'text-text-secondary clickableTint',
    variant === 'pill' && selected
      ? 'bg-surface-elevated border-border'
      : undefined,
    variant === 'pill' && !selected ? 'border-transparent' : undefined,
  ]);
}

function UnderlineRule(props: { selected: boolean }): JSX.Element {
  return (
    <span
      class={spaced([
        'absolute inset-x-0 -bottom-px border-b-2 transition-colors',
        props.selected ? 'border-text' : 'border-transparent',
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

function onTabKeyDown(tab: HTMLElement, event: KeyboardEvent): void {
  const list = tab.closest('[role="tablist"]');
  if (list === null) return;
  const tabs = Array.from(
    list.querySelectorAll<HTMLButtonElement>('[role="tab"]')
  );
  const next = nextRovingIndex({
    key: event.key,
    current: tabs.findIndex((tab) => tab === document.activeElement),
    disabled: tabs.map((tab) => tab.disabled),
    orientation: 'horizontal',
  });
  if (next === null) return;
  event.preventDefault();
  const target = tabs[next];
  target?.focus();
  target?.click();
}

function TabsTabItem<V extends string>(props: {
  item: TabItem<V>;
  selectedValue: V | undefined;
  variant: TabsVariant;
  equal: boolean;
  testId: string | undefined;
}): JSX.Element {
  const isSelected = (): boolean => props.item.value === props.selectedValue;
  return (
    <TabsTab
      value={props.item.value}
      class={tabClass(props.variant, isSelected(), props.equal)}
      data-testid={
        props.testId === undefined
          ? undefined
          : `${props.testId}-${props.item.value}`
      }
      data-component={componentId('Tab')}
      disabled={props.item.disabled === true}
      render={(attrs) => (
        <button {...attrs} disabled={props.item.disabled === true} />
      )}
      onKeyDown={(event) => onTabKeyDown(event.currentTarget, event)}
    >
      <span class="text textLabel whitespace-nowrap text-inherit">
        {props.item.label}
      </span>
      <Show when={props.item.badge !== undefined}>
        <span class="box self-center">
          <Badge label={String(props.item.badge)} intent="neutral" size="sm" />
        </span>
      </Show>
      <Show when={props.variant === 'underline'}>
        <UnderlineRule selected={isSelected()} />
      </Show>
    </TabsTab>
  );
}

function TabsPanelItem<V extends string>(props: {
  value: V;
  selectedValue: V | undefined;
  keepMounted: boolean;
  fill: boolean;
  render: ((value: V) => JSX.Element) | undefined;
}): JSX.Element {
  const isSelected = (): boolean => props.value === props.selectedValue;
  const visited = createMemo<boolean>((was) => was === true || isSelected());
  return (
    <TabsPanel
      keepMounted
      value={props.value}
      class={[
        'box [&[hidden]]:hidden focus-visible:outline-2 focus-visible:outline-focus-ring focus-visible:outline-offset-2',
        { 'flex-1 min-h-0': props.fill },
      ]}
      data-component={componentId('TabPanel')}
      tabindex={0}
    >
      <Show when={isSelected() || (props.keepMounted && visited())}>
        {props.render?.(props.value)}
      </Show>
    </TabsPanel>
  );
}

function TabsTabItems<V extends string>(props: {
  items: readonly TabItem<V>[];
  selectedValue: V | undefined;
  variant: TabsVariant;
  equal: boolean;
  testId: string | undefined;
}): JSX.Element {
  return (
    <For each={props.items} keyed={(item) => item.value}>
      {(item) => (
        <TabsTabItem
          item={item()}
          selectedValue={props.selectedValue}
          variant={props.variant}
          equal={props.equal}
          testId={props.testId}
        />
      )}
    </For>
  );
}

/**
 * `Tabs` -- sibling views of one place, one shown at a time (the WAI-ARIA
 * tabs pattern with automatic activation).
 *
 * - The tab list is one tab stop, the selected tab. ArrowLeft / ArrowRight
 *   move to the previous / next enabled tab (wrapping) and show it; Home and
 *   End jump to the first and last. Tab moves on into the panel.
 * - `value` + `onValueChange` control it; without `value` it keeps its own
 *   state from `defaultValue` (default: the first enabled tab).
 * - The panel is the `children` render prop, called with the selected value.
 *   Every tab has a panel element so `aria-controls` always resolves; only the
 *   selected one renders content, unless `keepMounted` keeps every panel
 *   rendered and hides the others.
 *
 * Variants:
 * - `underline` (default): the profile-tab look. A hairline track under the
 *   row and a 2px text-colored rule under the selected tab, whose label goes
 *   from secondary to full text color. Compact tabs share spare space and scroll when labels are long.
 * - `pill`: a segmented track; the selected tab is a raised pill.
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
  const variant = (): TabsVariant => props.variant ?? 'underline';
  const even = (): boolean => mode() === 'compact';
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
      data-component={componentId('Tabs')}
      data-variant={variant()}
    >
      <TabsList
        class={[
          LOOK[variant()].list,
          { 'self-start max-w-full': !even() && variant() === 'pill' },
        ]}
        aria-orientation="horizontal"
        aria-label={props['aria-label']}
        aria-labelledby={props['aria-labelledby']}
      >
        <TabsTabItems
          items={props.items}
          selectedValue={selected()}
          variant={variant()}
          equal={even()}
          testId={props.testId}
        />
      </TabsList>
      <For each={props.items.map((item) => item.value)}>
        {(value) => (
          <TabsPanelItem
            value={value}
            selectedValue={selected()}
            keepMounted={props.keepMounted === true}
            fill={props.fill === true}
            render={props.children}
          />
        )}
      </For>
    </SdkTabs>
  );
}
