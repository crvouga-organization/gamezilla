import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  type ComponentDataSet,
  dataAttrs,
} from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { createMemo, dynamicComponent, For, Show, untrack } from 'solid-js';
import {
  ApplicationNavigation,
  Bar,
  scrollActiveTabPaneToTop,
  useActivityLocation,
  useAppFrameBreadcrumbs,
  useAppFrameDockedPill,
  useAppFrameGlobalTrailing,
  useAppFrameLiveSpace,
  useAppFrameScreenActions,
  useAppFrameScreenTitleId,
  usePublishDockedPill,
  usePublishLiveSpace,
} from '../app-frame-chrome/index';
import { SdkButton } from '../button-parts/index';
import type { IconComponent } from '../create-icon/index';
import { iconPixels } from '../create-icon/index';
import { Maximize2Icon } from '../icons';
import type { ScreenBaseBreadcrumb } from '../screen-base-types';
import { BreadcrumbPills } from '../screen-breadcrumb-trail/pills';
import { useOptionalReducedMotion, useUiCue } from '../theme-context/index';
import styles from './bar-surface.module.css';

export {
  ApplicationNavigation,
  Bar,
  useActivityLocation,
  useAppFrameDockedPill,
};

export type AppNavItem = {
  readonly id: string;
  readonly label: string;
  readonly accessibleLabel?: string | undefined;
  readonly icon: IconComponent;
  readonly active: boolean;
  readonly onClick: () => void;
  readonly dataSet?: ComponentDataSet | undefined;
};

export type AppBarProps = {
  /** The product's mark and name (`AppLogo`). */
  leading?: JSX.Element | undefined;
  /** The primary destinations, in order. */
  items?: readonly AppNavItem[] | undefined;
  /**
   * The account menu and status. Defaults to the `AppFrameChromeProvider`
   * `globalTrailing` chrome.
   */
  trailing?: JSX.Element | undefined;
  /**
   * A minimized space's `LiveSpacePill`, set into the bar before the
   * account. Defaults to the pill a space published (`usePublishLiveSpace`).
   */
  live?: JSX.Element | undefined;
  dataSet?: ComponentDataSet | undefined;
};

const ART_SIZE = 24;

function trailKey(breadcrumbs: readonly ScreenBaseBreadcrumb[]): string {
  return breadcrumbs
    .slice(0, -1)
    .map(({ name, href }, index) =>
      typeof name === 'string' ? name : (href ?? `#${index}`)
    )
    .join(' / ');
}

function NavItem(props: { item: AppNavItem }): JSX.Element {
  const cue = useUiCue();
  const reduced = useOptionalReducedMotion();
  const Art = dynamicComponent(() => props.item.icon);
  const label = () => props.item.accessibleLabel ?? props.item.label;
  return (
    <SdkButton
      type="button"
      class={styles['appBarItem']}
      data-press-feedback=""
      aria-label={label()}
      title={label()}
      aria-current={props.item.active ? 'page' : undefined}
      onClick={(event) => {
        if (props.item.active)
          scrollActiveTabPaneToTop(
            event.currentTarget,
            reduced?.() ? 'instant' : 'smooth'
          );
        else cue('tab');
        props.item.onClick();
      }}
      {...dataAttrs({ component: 'AppBarItem', ...props.item.dataSet })}
    >
      <span class={styles['appBarArt']}>
        <Art
          size={iconPixels(ART_SIZE)}
          color={props.item.active ? 'onPrimary' : 'textSecondary'}
        />
      </span>
      <span
        class={styles['appBarItemLabel']}
        data-slot="label"
        data-label={props.item.label}
      >
        {props.item.label}
      </span>
    </SdkButton>
  );
}

/**
 * `AppBar` -- the app's own bar when no space is open: one flat row with the product's mark, the primary destinations centered (the
 * current one a raised green tile, `aria-current="page"`), and
 * the account. A minimized space’s `LiveSpacePill` sits inside the bar before
 * the account, so it never adds a row or moves the page. On a subscreen (a
 * screen with ancestors) the destinations give way to its breadcrumbs. An open space
 * replaces it with its `SpaceBar`; the two never stack. Wide layouts only:
 * a phone navigates from the `BottomTabBar`.
 *
 * Destinations are buttons in a `navigation` landmark (not ARIA tabs), in
 * the `banner` landmark; Tab moves through them in order. An item's `name`
 * is its accessible name when that says more than the label, such as a count
 * its icon shows ("3 Notifications, unread"). It must contain the visible
 * words in the order drawn, the count first.
 */
export function AppBar(props: AppBarProps): JSX.Element {
  const { t } = useLingui();
  const globalTrailing = useAppFrameGlobalTrailing();
  const published = useAppFrameLiveSpace();
  const breadcrumbs = useAppFrameBreadcrumbs();
  const titleId = useAppFrameScreenTitleId();
  const screenActions = useAppFrameScreenActions();
  const trail = createMemo(() => trailKey(breadcrumbs()));
  const live = (): JSX.Element => props.live ?? published();
  const trailing = (): JSX.Element => props.trailing ?? globalTrailing();
  return (
    <Bar
      as="header"
      frame="wide"
      dataSet={{ component: 'AppBar', ...props.dataSet }}
    >
      <div class={styles['appBarBrand']}>{props.leading}</div>
      <Show
        when={breadcrumbs().length > 1}
        fallback={
          <Show when={(props.items?.length ?? 0) > 0}>
            <nav class={styles['appBarNav']} aria-label={t`Navigation`}>
              <For each={props.items ?? []} keyed={(item) => item.id}>
                {(item) => <NavItem item={item()} />}
              </For>
            </nav>
          </Show>
        }
      >
        <Show when={trail()} keyed>
          <div class={styles['appBarNav']}>
            <BreadcrumbPills breadcrumbs={breadcrumbs()} titleId={titleId()} />
          </div>
        </Show>
      </Show>
      <div class={styles['appBarEnd']}>
        <Show when={breadcrumbs().length > 1 ? screenActions() : null}>
          {(node) => <div class={styles['appBarLive']}>{node()}</div>}
        </Show>
        <Show when={live()}>
          {(node) => <div class={styles['appBarLive']}>{node()}</div>}
        </Show>
        <Show when={trailing()}>
          {(node) => <div class={styles['appBarAccount']}>{node()}</div>}
        </Show>
      </div>
    </Bar>
  );
}

export type LiveSpacePillProps = {
  'aria-haspopup'?: 'dialog';
  'aria-expanded'?: boolean;
  'aria-controls'?: string | undefined;
  /** What is running: the space, or its game (`Chess`). */
  title: string;
  /** Where it stands, after a dot: `your turn`, `2 people here`. */
  detail?: string | undefined;
  /**
   * `live` (mint light) while the space is in touch; `reconnecting` (amber)
   * while it is not. The words say it too.
   */
  status?: 'live' | 'reconnecting' | undefined;
  /** The whole accessible name: "Return to Chess, your turn". */
  label: string;
  /** Reopens the space. */
  onOpen: () => void;
  /**
   * `bar` (default): inside the app bar, before the account. `dock`: a chip
   * on its own row above a phone's tab bar.
   */
  placement?: 'bar' | 'dock' | undefined;
  /** Rendered as `data-testid`. */
  testId?: string | undefined;
  dataSet?: ComponentDataSet | undefined;
};

/**
 * `LiveSpacePill` -- a minimized space, still running: a return control with
 * a status light, what is running and where it stands ("Chess · your turn").
 * In the app bar (`bar`) it sits inside the bar's own height; docked on a
 * phone (`dock`) it takes its own row above the tab bar, so it never covers
 * the screen's last controls. Both end in the expand glyph that says it
 * leads back into the space, and both press as a 44px target. Pressing it reopens
 * the space at once, without a transition.
 *
 * @example
 * ```tsx
 * <LiveSpacePill title="Chess" detail="your turn" label="Return to Chess, your turn" onOpen={open} />
 * ```
 */
export function LiveSpacePill(props: LiveSpacePillProps): JSX.Element {
  return (
    <>
      <Show when={props.placement === 'dock'}>
        <DockedPillPresence />
      </Show>
      <LiveSpacePillButton {...props} />
    </>
  );
}

/**
 * The empty place of a `LiveSpacePill` docked above the tab bar, held while
 * the person's live spaces are still being read from this device, so the
 * pill arriving later does not push the screen's last controls up. It takes
 * the pill's row, shows nothing and is never reachable.
 */
export function LiveSpacePillReservation(): JSX.Element {
  return (
    <div
      class={styles['livePill']}
      data-placement="dock"
      data-reserved="true"
      aria-hidden="true"
      inert
      {...dataAttrs({ component: 'LiveSpacePillReservation' })}
    />
  );
}

function DockedPillPresence(): JSX.Element {
  usePublishDockedPill();
  return null;
}

function LiveSpacePillButton(props: LiveSpacePillProps): JSX.Element {
  const cue = useUiCue();
  return (
    <button
      type="button"
      aria-haspopup={props['aria-haspopup']}
      aria-expanded={
        props['aria-expanded'] === undefined
          ? undefined
          : props['aria-expanded']
            ? 'true'
            : 'false'
      }
      aria-controls={props['aria-controls']}
      class={`${styles['livePill']} hitTarget`}
      data-press-feedback=""
      data-status={props.status ?? 'live'}
      data-placement={props.placement ?? 'bar'}
      data-testid={props.testId}
      aria-label={props.label}
      title={props.label}
      onClick={() => {
        cue('forward');
        props.onOpen();
      }}
      {...dataAttrs({ component: 'LiveSpacePill', ...props.dataSet })}
    >
      <span class={styles['pillLight']} aria-hidden="true" />
      <span class={styles['pillLabel']} aria-hidden="true">
        <span class={styles['pillTitle']}>{props.title}</span>
        <Show when={props.detail}>
          {(detail) => (
            <span class={styles['pillDetail']}>{`· ${detail()}`}</span>
          )}
        </Show>
      </span>
      <span class={styles['pillExpand']} aria-hidden="true">
        <Maximize2Icon
          size={iconPixels(props.placement === 'dock' ? 20 : 16)}
          tone="inherit"
        />
      </span>
    </button>
  );
}

function PublishedActivity(props: { content: JSX.Element }): JSX.Element {
  usePublishLiveSpace(untrack(() => props.content));
  return null;
}

/** Publish one live control to the active navigation landmark. */
export function LiveActivityHost(props: {
  control: (placement: 'bar' | 'dock') => JSX.Element;
}): JSX.Element {
  const location = useActivityLocation();
  return (
    <Show when={location() === 'bar'} fallback={props.control('dock')}>
      <PublishedActivity content={props.control('bar')} />
    </Show>
  );
}
