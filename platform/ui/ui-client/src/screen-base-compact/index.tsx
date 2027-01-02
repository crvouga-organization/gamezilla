import { useOptionalTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, onCleanup, Show, untrack } from 'solid-js';
import { useAppFrameGlobalTrailing } from '../app-frame-chrome/index';
import {
  type NavigationDirection,
  type NavigationTransitionController,
  useOptionalNavigationTransition,
} from '../navigation-transition';
import { useSwipeDismiss } from '../presence';
import { ScreenBaseCompactBody } from '../screen-base-compact-body/index';
import { ScreenBaseHeader } from '../screen-base-header/index';
import { deriveHeaderLayout, lastBreadcrumbTitle } from '../screen-base-logic';
import type { ScreenBasePrimaryActionRender } from '../screen-base-primary-action/index';
import { WithScreenBasePrimaryAction } from '../screen-base-primary-action/index';
import { useBodyScrolled } from '../screen-base-scroll-edge';
import type { ScreenBaseProps } from '../screen-base-types';
import { useScreenActive, useScreenFocus } from '../screen-focus/index';
import type { ScreenTitleScrollProps } from '../screen-title-context/index';
import {
  ScreenTitleProvider,
  useScreenTitleScroll,
} from '../screen-title-context/index';
import { useUiCue } from '../theme-context/index';
import { useBreadcrumbClick } from '../use-breadcrumb-nav';

const EDGE_BACK_ZONE_PX = 28;
const PUSH_ENTRANCE_FALLBACK_MS = 380;

type ShellProps = ScreenBaseProps & {
  primary: ScreenBasePrimaryActionRender | undefined;
  titleScroll: ScreenTitleScrollProps | undefined;
};

function compactArrivalClass(
  direction: NavigationDirection,
  isSubscreen: boolean,
  arriving: boolean
): string | undefined {
  if (arriving) return 'screenArriving';
  if (direction === 'push' && isSubscreen) return 'screenPushEnter';
  if (direction === 'pop') return 'screenPopEnter';
  if (direction === 'replace') return 'screenReplaceEnter';
  return undefined;
}

function isRtlHost(el: HTMLElement | undefined): boolean {
  const dir =
    el?.closest('[dir]')?.getAttribute('dir') ??
    el?.ownerDocument.documentElement.getAttribute('dir');
  return dir === 'rtl';
}

function useCompactEdgeBack(args: {
  readonly root: () => HTMLDivElement | undefined;
  readonly headerLayout: () => ReturnType<typeof deriveHeaderLayout>;
  readonly screenActive: () => boolean;
}) {
  const resolveClick = useBreadcrumbClick();
  const cue = useUiCue();
  const nav = useOptionalNavigationTransition();
  const edgeBack = useSwipeDismiss({
    directions: () => (isRtlHost(args.root()) ? ['left'] : ['right']),
    enabled: () => args.headerLayout().showBack && args.screenActive(),
    edgeZone: { edge: 'inline-start', sizePx: EDGE_BACK_ZONE_PX },
    completeBeforeDismiss: true,
    onThresholdChange: (crossed) => {
      if (crossed) cue('pick');
    },
    onFrame: (progress) => nav?.publishSwipeFrame(progress),
    onProgress: (progress, settling, meta) => {
      const dismissing = meta?.dismissing === true;
      nav?.setSwipe({
        active: !settling && !dismissing && progress > 0,
        progress,
        settling: settling && !dismissing,
        dismissing,
        durationMs: meta?.durationMs,
      });
    },
    onDismiss: () => {
      const crumb = args.headerLayout().backCrumb;
      if (crumb !== undefined) {
        nav?.skipNextTransition();
        cue('back');
        resolveClick(crumb)?.();
      }
    },
  });
  onCleanup(() => nav?.clearSwipe());
  return { edgeBack, nav };
}

function useOneShotArrival(args: {
  readonly initial: () => string | undefined;
  readonly active: () => boolean;
  readonly root: () => HTMLDivElement | undefined;
  readonly nav: NavigationTransitionController | undefined;
}): () => string | undefined {
  const timers = useOptionalTimers();
  // Breadcrumbs can still be loading, so the first answer is awaited, then kept.
  const initial = createMemo(
    (decided: { readonly arrival: string | undefined } | undefined) =>
      decided ?? { arrival: args.initial() }
  );
  const [ended, setEnded] = createSignal(false);
  const arrival = (): string | undefined =>
    ended() ? undefined : initial().arrival;
  createSteadyEffect(args.active, (isActive) => {
    if (!isActive) setEnded(true);
  });
  createSteadyEffect(
    () => (arrival() === 'screenPushEnter' ? args.root() : undefined),
    (el) => {
      if (el === undefined) return undefined;
      args.nav?.notifyPushStart();
      if (timers === undefined) return undefined;
      let done = false;
      const finish = (): void => {
        if (done) return;
        done = true;
        setEnded(true);
        args.nav?.notifyPushEnd();
      };
      const onEnd = (ev: AnimationEvent): void => {
        if (ev.target === el) finish();
      };
      el.addEventListener('animationend', onEnd);
      const id = timers.setTimeout(finish, PUSH_ENTRANCE_FALLBACK_MS);
      return () => {
        el.removeEventListener('animationend', onEnd);
        timers.clearTimeout(id);
        if (!done) args.nav?.notifyPushEnd();
      };
    }
  );
  return arrival;
}

function CompactShellContent(props: {
  readonly shell: ShellProps;
  readonly scrolled: boolean;
  readonly globalTrailing: JSX.Element;
}): JSX.Element {
  return (
    <>
      <ScreenBaseHeader
        breadcrumbs={props.shell.breadcrumbs}
        actions={props.shell.actions ?? []}
        leading={props.shell.leading}
        largeTitle={props.shell.largeTitle}
        scrolled={props.scrolled}
        hideTitle={props.shell.titlePlacement === 'content'}
        globalTrailing={props.globalTrailing}
        renderActionsMenu={props.shell.renderActionsMenu}
      />
      <ScreenBaseCompactBody
        scroll={props.shell.scroll === true}
        largeTitle={props.shell.largeTitle === true}
        content={props.shell.content}
        footer={props.shell.footer}
        bottomBar={props.shell.bottomBar}
        primary={props.shell.primary}
        primaryActionBottomInset={props.shell.primaryActionBottomInset ?? 0}
        titleScroll={props.shell.titleScroll}
      />
    </>
  );
}

function CompactShell(props: ShellProps): JSX.Element {
  const globalTrailing = useAppFrameGlobalTrailing();
  const headerLayout = createMemo(() => deriveHeaderLayout(props.breadcrumbs));
  const screenActive = useScreenActive();
  const [root, setRoot] = createSignal<HTMLDivElement>();
  const { edgeBack, nav } = useCompactEdgeBack({
    root,
    headerLayout,
    screenActive,
  });
  const arrivalClass = useOneShotArrival({
    initial: () =>
      compactArrivalClass(
        untrack(() => nav?.direction() ?? 'initial'),
        headerLayout().showBack,
        untrack(() => props.arriving === true)
      ),
    active: screenActive,
    root,
    nav,
  });
  useScreenFocus(root, () => props.screenId);
  const scrolled = useBodyScrolled(root);
  const edgeActive = (): boolean =>
    edgeBack.swiping() || edgeBack.settling() || edgeBack.dismissing();
  return (
    <div
      ref={(el) => {
        setRoot(el);
        edgeBack.ref(el);
      }}
      class={['box flex-1 min-h-0', arrivalClass()]}
      style={edgeBack.style()}
      data-swipe-edge-back={edgeActive() ? '' : undefined}
      {...edgeBack.attrs()}
      {...dataAttrs({
        component: 'ScreenBase',
        mode: 'compact',
        ...props.dataSet,
        screen: props.screenId,
      })}
    >
      <CompactShellContent
        shell={props}
        scrolled={scrolled()}
        globalTrailing={globalTrailing()}
      />
    </div>
  );
}

function LargeTitleShell(props: Omit<ShellProps, 'titleScroll'>): JSX.Element {
  const titleScroll = useScreenTitleScroll();
  return <CompactShell {...props} titleScroll={titleScroll} />;
}

/**
 * Compact (mobile / tablet) `ScreenBase`: full-bleed `TopBar` shell over a
 * constrained body.
 *
 * Body scrollbars must sit flush with the screen edge:
 * - Whole-body scroll → pass `scroll` (padding lives inside the scroller).
 * - Sticky chrome + nested list → use `ScreenBodyScrollView` /
 *   `ScreenBodyVirtualList`; the body provides `ContentEdgePaddingProvider`
 *   so nested scrollers bleed under horizontal padding automatically.
 *
 * Pass `largeTitle` for a body heading that reveals in the TopBar after scroll.
 * The TopBar's hairline appears once any scroller in the body leaves its top
 * (`useBodyScrolled`).
 */
export function ScreenBaseCompact(props: ScreenBaseProps): JSX.Element {
  return (
    <WithScreenBasePrimaryAction config={props.primaryAction}>
      {(primary) => (
        <Show
          when={props.largeTitle === true}
          fallback={
            <CompactShell
              {...props}
              primary={primary}
              titleScroll={undefined}
            />
          }
        >
          <ScreenTitleProvider title={lastBreadcrumbTitle(props.breadcrumbs)}>
            <LargeTitleShell {...props} primary={primary} />
          </ScreenTitleProvider>
        </Show>
      )}
    </WithScreenBasePrimaryAction>
  );
}
