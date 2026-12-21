import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { Button as SdkButton } from '@ui-sdk/solid/button';
import { dynamicComponent, For, Show } from 'solid-js';
import styles from '../app-bar/bar-surface.module.css';
import { Bar } from '../app-frame-chrome/index';
import { Badge } from '../badge/index';
import type { IconComponent } from '../create-icon/index';
import { LinkHost } from '../link-host';
import { useUiCue } from '../theme-context/index';

export type BottomTabBarItem = {
  readonly id: string;
  readonly label: string;
  readonly accessibleLabel?: string | undefined;
  readonly icon: IconComponent;
  readonly current: boolean;
  readonly href?: string | undefined;
  readonly onPress?: (() => void) | undefined;
  readonly badge?: string | undefined;
  readonly dataSet?: ComponentDataSet | undefined;
};

export type BottomTabBarProps = {
  readonly items: readonly BottomTabBarItem[];
  /** Names the navigation landmark. */
  readonly 'aria-label': string;
  /**
   * What docks above the bar: a minimized space's `LiveSpacePill`
   * (`placement="dock"`).
   */
  readonly dock?: JSX.Element | undefined;
  /** DOM `data-*` identifiers for the bar. */
  readonly dataSet?: ComponentDataSet | undefined;
};

const STROKE_CURRENT = 2.5;
const STROKE_DEFAULT = 2;

const ITEM_CLASS =
  'clickable group flex-1 min-w-0 min-h-14 items-center justify-center gap-1 px-1 py-1';

function isModifiedClick(event: MouseEvent): boolean {
  return (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  );
}

function BottomTabBarItemFace(props: { item: BottomTabBarItem }): JSX.Element {
  const Icon = dynamicComponent(() => props.item.icon);
  return (
    <>
      <span
        class={[
          styles['tabBarIndicator'],
          {
            'group-hover:bg-interactive-hover group-active:bg-interactive-press':
              !props.item.current,
          },
        ]}
        data-current={props.item.current ? 'true' : 'false'}
        data-slot="indicator"
      >
        <span class="box relative items-center justify-center">
          <Icon
            strokeWidth={props.item.current ? STROKE_CURRENT : STROKE_DEFAULT}
            color={props.item.current ? 'text' : 'textSecondary'}
          />
          <Show when={props.item.badge}>
            {(badge) => (
              <span class="box absolute -top-1 -right-3" aria-hidden="true">
                <Badge
                  label={badge()}
                  intent="destructive"
                  tone="solid"
                  size="sm"
                />
              </span>
            )}
          </Show>
        </span>
      </span>
      <span
        class="text textCaption reserveBold"
        data-label={props.item.label}
        data-slot="label"
      >
        <span
          class={[
            'text textCaption controlLabel transition-colors',
            {
              'text-text font-semibold': props.item.current,
              'text-text-secondary': !props.item.current,
            },
          ]}
        >
          {props.item.label}
        </span>
      </span>
    </>
  );
}

function scrollActiveTabPaneToTop(): void {
  if (typeof document === 'undefined') return;
  const panes = document.querySelectorAll<HTMLElement>(
    '[data-tab-active="true"]'
  );
  for (const pane of panes) {
    if (pane.dataset['tabPane'] === '__tabs__') continue;
    const scrollers = pane.querySelectorAll<HTMLElement>(
      '.scroll, [data-component="VirtualList"]'
    );
    for (const scroller of scrollers) {
      if (scroller.scrollTop <= 0) continue;
      const host: { scrollTo?: HTMLElement['scrollTo'] } = scroller;
      if (host.scrollTo !== undefined)
        scroller.scrollTo({ top: 0, behavior: 'smooth' });
      else scroller.scrollTop = 0;
    }
  }
}

function BottomTabBarLink(props: {
  item: BottomTabBarItem;
  href: string;
}): JSX.Element {
  const cue = useUiCue();
  const onClick = (event: MouseEvent): void => {
    if (isModifiedClick(event)) return;
    if (props.item.current) scrollActiveTabPaneToTop();
    else cue('tab');
    const press = props.item.onPress;
    if (press === undefined) return;
    event.preventDefault();
    press();
  };
  return (
    <LinkHost
      class={ITEM_CLASS}
      {...dataAttrs({ component: 'BottomTabBarItem', ...props.item.dataSet })}
      href={props.href}
      aria-label={[
        props.item.badge,
        props.item.accessibleLabel ?? props.item.label,
      ]
        .filter(Boolean)
        .join(' ')}
      aria-current={props.item.current ? 'page' : undefined}
      onClick={onClick}
    >
      <BottomTabBarItemFace item={props.item} />
    </LinkHost>
  );
}

function BottomTabBarButton(props: { item: BottomTabBarItem }): JSX.Element {
  const cue = useUiCue();
  return (
    <SdkButton
      class={ITEM_CLASS}
      {...dataAttrs({ component: 'BottomTabBarItem', ...props.item.dataSet })}
      type="button"
      aria-label={[
        props.item.badge,
        props.item.accessibleLabel ?? props.item.label,
      ]
        .filter(Boolean)
        .join(' ')}
      aria-current={props.item.current ? 'page' : undefined}
      onClick={() => {
        if (props.item.current) scrollActiveTabPaneToTop();
        else cue('tab');
        props.item.onPress?.();
      }}
    >
      <BottomTabBarItemFace item={props.item} />
    </SdkButton>
  );
}

/**
 * `BottomTabBar` -- the compact bottom navigation: one destination per item, icon
 * over label, pinned under the content on phones. A minimized space's
 * `LiveSpacePill` docks above it (`dock`).
 *
 * - **Look.** A flat row on the page (`Bar`), clear of the bottom safe area. Each destination's picture sits in a 32px tile
 *   with its label underneath. The current tile is raised violet plastic on
 *   its lip and its label turns full ink and semibold. Each label box is held at its semibold width
 *   (`reserveBold`), so selection never reflows the labels.
 * - **Meaning.** A `navigation` landmark of links or buttons, never an ARIA
 *   `tablist`: that role needs `tab` children, panels and arrow-key roving,
 *   and a listener would hear an empty tab list (ACT bc4a75). The current
 *   item carries `aria-current="page"`, so color never carries it alone.
 * - **Activation.** `href` makes the item a real link (modified clicks still
 *   open a new tab); `onPress` alongside it takes over a plain click. An item
 *   with only `onPress` is a button.
 * - **Badge.** A short count or mark over the icon's top end. The accessible
 *   name includes the visible badge before the label.
 *
 * @example
 * ```tsx
 * <BottomTabBar
 *   aria-label={t`Navigation`}
 *   items={[
 *     { id: 'home', label: t`Home`, icon: HouseIcon, current: true, href: '/' },
 *     { id: 'inbox', label: t`Inbox`, icon: InboxIcon, current: false, href: '/inbox', badge: '3' },
 *   ]}
 * />
 * ```
 */
export function BottomTabBar(props: BottomTabBarProps): JSX.Element {
  return (
    <>
      <div class={styles['tabBarLive']}>{props.dock}</div>
      <div
        class={[styles['tabBarDock'], 'safeBottom']}
        {...dataAttrs({ component: 'BottomTabBar', ...props.dataSet })}
      >
        <Bar as="nav" label={props['aria-label']}>
          <div class={styles['tabBarItems']}>
            <For each={props.items}>
              {(item) => (
                <Show
                  when={item.href}
                  fallback={<BottomTabBarButton item={item} />}
                  keyed
                >
                  {(href) => <BottomTabBarLink item={item} href={href} />}
                </Show>
              )}
            </For>
          </div>
        </Bar>
      </div>
    </>
  );
}
