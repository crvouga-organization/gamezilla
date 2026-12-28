import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { createSignal, Show, untrack } from 'solid-js';
import type { ScreenRefreshHandler } from '../pull-to-refresh/index';
import type { ScreenMeasure } from '../screen-base-types';
import { ScreenFooter } from '../screen-column/index';
import { useScreenFocus } from '../screen-focus/index';
import { ScreenIntro } from '../screen-intro/index';
import { createScreenSlot } from '../screen-slot';
import { ScrollView } from '../scroll-view/index';
import { useLayoutMode } from '../use-layout-mode';
import styles from './embedded-screen.module.css';

export type EmbeddedScreenProps = {
  /** Stable screen identifier rendered as `data-screen` (spec / dev tooling). */
  screenId: string;
  /** Restore the scroller when returning to this view within the same path. */
  scrollScope?: string | undefined;
  /** Body title (`h1`). Omit when the host's bar already names this screen. */
  title?: JSX.Element | undefined;
  /** One quiet line under the title. */
  subtitle?: JSX.Element | undefined;
  /** The screen's own commands, at the title's end (`ScreenIntro`). */
  actions?: JSX.Element | undefined;
  /** The body column's measure. Defaults to `menu`. */
  width?: ScreenMeasure | undefined;
  /**
   * Compact precision workspaces may use the 4px inset: `narrow` on every
   * compact screen, `narrowest` only below 360px. The default is 16px.
   */
  compactInset?: 'standard' | 'narrow' | 'narrowest' | undefined;
  /**
   * The host already scrolls and pads this body (a routed `ContentScreen`):
   * render the title block and the sections only, with no scroller and no
   * edge padding of its own, so the page has one scroller and one edge.
   */
  nested?: boolean | undefined;
  /**
   * The children scroll themselves (a list under a pinned search field, a
   * detail over a pinned footer): the screen is a fixed frame that fills
   * the host, with the same edge padding and title block and no scroller of
   * its own, so the page still has one scroller.
   */
  fill?: boolean | undefined;
  /** Pull-to-refresh handler when this embedded screen owns its scroller. */
  onRefresh?: ScreenRefreshHandler | undefined;
  /**
   * The screen's main command. Phones pin it to the foot of the screen; wide
   * layouts show it directly after the content.
   */
  footer?: JSX.Element | undefined;
  children: JSX.Element;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
};

/**
 * `EmbeddedScreen` -- a screen that lives inside a host's chrome.
 *
 * The host (a space, a tab shell) already owns the one top bar: its title,
 * its back control and its actions. A screen shown inside it never paints a
 * second bar. It scrolls, keeps one content width, and may open with a title
 * block in the body. Back navigation is registered with the host, not drawn
 * here.
 *
 * Every in-host template composes this one, so they share the same edge
 * padding, width and title treatment: `MainMenuScreen` (a menu of
 * destinations) and `GameScreen` (a game). The body is one column at the
 * screen's measure (`menu` unless the template asks for `full`), its title
 * block inside it. The capped column is centered in the host, title
 * included, retaining the 16px page inset on narrow screens. A `full`
 * column spans the frame. The `footer` follows the same rule as a routed
 * screen's: under the thumb on phones, after the content on wide layouts.
 *
 * @example
 * ```tsx
 * <EmbeddedScreen screenId="puzzle-stats" title="Puzzle stats">
 *   <MenuSection … />
 * </EmbeddedScreen>
 * ```
 */
export function EmbeddedScreen(props: EmbeddedScreenProps): JSX.Element {
  const [root, setRoot] = createSignal<HTMLDivElement>();
  useScreenFocus(root, () => props.screenId);
  const takesFooter = untrack(() => 'footer' in props);
  return (
    <Show
      when={props.nested !== true && props.fill !== true}
      fallback={<EmbeddedColumn {...props} setRoot={setRoot} />}
    >
      <Show
        when={takesFooter}
        fallback={<EmbeddedScroller {...props} setRoot={setRoot} />}
      >
        <FootedScroller {...props} setRoot={setRoot} />
      </Show>
    </Show>
  );
}

type FramedProps = EmbeddedScreenProps & {
  setRoot: (el: HTMLDivElement) => void;
};

function useInset(): () => boolean {
  const mode = useLayoutMode();
  return () => mode() !== 'wide';
}

function EmbeddedFooter(props: { children: JSX.Element }): JSX.Element {
  return (
    <ScreenFooter measure={undefined} safeBottom>
      {props.children}
    </ScreenFooter>
  );
}

function EmbeddedColumn(props: FramedProps): JSX.Element {
  const inset = useInset();
  const footer = createScreenSlot(() => props.footer);
  return (
    <div
      ref={props.setRoot}
      class={[
        props.fill === true
          ? 'box flex-1 min-h-0 self-stretch min-w-0 gap-ui-lg pt-ui-sm'
          : 'box self-stretch min-w-0 gap-4',
        {
          'px-ui-lg':
            props.fill === true && inset() && standardInset(props.compactInset),
          'px-ui-xs':
            props.fill === true && inset() && props.compactInset === 'narrow',
          [styles['narrowest'] ?? '']:
            props.fill === true &&
            inset() &&
            props.compactInset === 'narrowest',
        },
      ]}
      {...dataAttrs({
        component: 'EmbeddedScreen',
        ...props.dataSet,
        screen: props.screenId,
      })}
    >
      <ScreenIntro
        title={props.title}
        subtitle={props.subtitle}
        actions={props.actions}
      />
      {props.children}
      <Show when={footer.present()}>{footer.content()}</Show>
    </div>
  );
}

function FootedScroller(props: FramedProps): JSX.Element {
  const inset = useInset();
  const footer = createScreenSlot(() => props.footer);
  const pinned = () => inset() && footer.present();
  return (
    <div
      ref={props.setRoot}
      class="box flex-1 min-h-0 self-stretch min-w-0"
      {...dataAttrs({
        component: 'EmbeddedScreen',
        ...props.dataSet,
        screen: props.screenId,
      })}
    >
      <EmbeddedBody
        screen={props}
        dataSet={undefined}
        paddingBottom={pinned() ? 'lg' : '2xl'}
      >
        <Show when={!inset() && footer.present()}>
          <EmbeddedFooter>{footer.content()}</EmbeddedFooter>
        </Show>
      </EmbeddedBody>
      <Show when={pinned()}>
        <EmbeddedFooter>{footer.content()}</EmbeddedFooter>
      </Show>
    </div>
  );
}

function EmbeddedScroller(props: FramedProps): JSX.Element {
  const inset = useInset();
  return (
    <EmbeddedBody
      screen={props}
      scrollerRef={props.setRoot}
      paddingBottom="2xl"
      dataSet={{
        component: 'EmbeddedScreen',
        ...props.dataSet,
        screen: props.screenId,
        ...(inset() && props.compactInset === 'narrowest'
          ? { 'compact-inset': 'narrowest' }
          : {}),
      }}
    />
  );
}

function EmbeddedBody(props: {
  screen: EmbeddedScreenProps;
  scrollerRef?: ((el: HTMLDivElement) => void) | undefined;
  dataSet: ComponentDataSet | undefined;
  paddingBottom: 'lg' | '2xl';
  children?: JSX.Element | undefined;
}): JSX.Element {
  const inset = useInset();
  return (
    <ScrollView
      ref={(el) => {
        props.scrollerRef?.(el);
      }}
      grow
      scrollScope={props.screen.scrollScope}
      onRefresh={props.screen.onRefresh}
      self="stretch"
      width="full"
      dataSet={props.dataSet}
      paddingX={
        inset()
          ? props.screen.compactInset === 'narrow'
            ? 'xs'
            : standardInset(props.screen.compactInset)
              ? 'lg'
              : undefined
          : undefined
      }
      paddingTop="sm"
      paddingBottom={props.paddingBottom}
      gap="lg"
      measure={props.screen.width ?? 'menu'}
      measureAlign="center"
    >
      <ScreenIntro
        title={props.screen.title}
        subtitle={props.screen.subtitle}
        actions={props.screen.actions}
      />
      {props.screen.children}
      {props.children}
    </ScrollView>
  );
}

function standardInset(inset: EmbeddedScreenProps['compactInset']): boolean {
  return inset !== 'narrow' && inset !== 'narrowest';
}
