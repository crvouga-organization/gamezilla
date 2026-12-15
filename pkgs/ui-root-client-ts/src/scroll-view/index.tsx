import { componentDataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { useContentEdgePadding } from '../content-edge-padding/index';
import { flexContainerClass, spaced } from '../layout-classes';
import type { Align } from '../layout-props';
import {
  PullToRefreshIndicator,
  pullToRefreshStyles,
  usePullToRefresh,
} from '../pull-to-refresh/index';
import { SCREEN_MAX_WIDTH, type ScreenMeasure } from '../screen-base-types';
import { useScrollRestoration } from '../scroll';
import type { ScrollFrameProps } from '../scroll-frame';
import { scrollFlush, scrollFrameClass, scrollHandlers } from '../scroll-frame';
import type { SpacingProps } from '../space-classes';
import { spacingClass } from '../space-classes';

export type { ScrollMaxHeight, ScrollRole } from '../scroll-frame';

export type ScrollViewProps = ScrollFrameProps &
  SpacingProps & {
    /** Cross-axis alignment of the content. Default `stretch`. */
    align?: Align | undefined;
    /** Grow the content to at least the scroller height (pins a footer). */
    fill?: boolean | undefined;
    /** Cap the content at a screen measure (`menu` / `prose` / `full`). */
    measure?: ScreenMeasure | undefined;
    /**
     * Where a measured content column sits: on the leading edge (default)
     * or centered in the scroller, the scrollbar still at the frame edge.
     */
    measureAlign?: 'start' | 'center' | undefined;
    /** Scroll along the x axis instead. */
    horizontal?: boolean | undefined;
    /**
     * Remember this scroller's position for the screen it is on, and put it
     * back when a person returns by going back. The screen's main scroller
     * sets this; `ScreenBase` and `ScreenBodyScrollView` already do.
     */
    restorePosition?: boolean | undefined;
    /** Identify an in-page view independently of the route's query string. */
    scrollScope?: string | undefined;
    /** Hide the scrollbar (still scrollable). */
    hideScrollbar?: boolean | undefined;
    children?: JSX.Element | undefined;
  };

function measureClass(
  measure: ScrollViewProps['measure'],
  align: ScrollViewProps['measureAlign']
): string | undefined {
  if (measure === undefined) return undefined;
  return align === 'center' ? 'w-full mx-auto' : 'self-start w-full';
}

function scrollerClassFor(
  config: ScrollViewProps,
  pullEnabled: boolean
): string {
  return spaced([
    'scroll',
    config.horizontal === true ? 'scrollHorizontal' : undefined,
    config.hideScrollbar === true ? 'scrollHideBar' : undefined,
    pullEnabled ? pullToRefreshStyles['host'] : undefined,
    scrollFrameClass(config),
  ]);
}

function contentClassFor(
  config: ScrollViewProps,
  flushContentClass: string | undefined,
  pullVisible: boolean
): string {
  return spaced([
    'scrollContent',
    config.horizontal === true ? 'scrollContentHorizontal' : undefined,
    pullVisible ? pullToRefreshStyles['content'] : undefined,
    flushContentClass,
    spacingClass(config),
    flexContainerClass({ align: config.align }),
    config.fill === true ? 'grow' : undefined,
    measureClass(config.measure, config.measureAlign),
  ]);
}

function mergeContentStyle(
  measure: ScrollViewProps['measure'],
  pullStyle: JSX.CSSProperties | undefined
): JSX.CSSProperties | undefined {
  if (measure === undefined) return pullStyle;
  if (pullStyle === undefined)
    return { 'max-width': SCREEN_MAX_WIDTH[measure] };
  return { 'max-width': SCREEN_MAX_WIDTH[measure], ...pullStyle };
}

function ScrollViewFrame(props: {
  readonly view: ScrollViewProps;
  readonly flushContentClass: string | undefined;
}): JSX.Element {
  const restoration = useScrollRestoration(
    () =>
      props.view.restorePosition === true ||
      props.view.scrollScope !== undefined,
    () => props.view.scrollScope
  );
  const pullEnabled = (): boolean =>
    props.view.onRefresh !== undefined && props.view.horizontal !== true;
  const pull = usePullToRefresh({
    onRefresh: () => props.view.onRefresh,
    enabled: pullEnabled,
  });
  return (
    <div
      ref={[props.view.ref, restoration.ref, pull.ref]}
      class={scrollerClassFor(props.view, pullEnabled())}
      {...componentDataAttrs('ScrollView', props.view.dataSet)}
      {...pull.hostAttrs()}
      id={props.view.id}
      role={props.view.role}
      aria-label={props.view['aria-label']}
      aria-labelledby={props.view['aria-labelledby']}
      tabindex={props.view.tabIndex ?? 0}
      {...scrollHandlers(props.view)}
      onScroll={(event) => {
        props.view.onScroll?.(event);
        restoration.onScroll(event);
      }}
    >
      <PullToRefreshIndicator
        phase={pull.phase()}
        distance={pull.distance()}
        progress={pull.progress()}
        armed={pull.armed()}
      />
      <div
        class={contentClassFor(
          props.view,
          props.flushContentClass,
          pull.visible()
        )}
        style={mergeContentStyle(props.view.measure, pull.contentStyle())}
        {...pull.contentAttrs()}
        data-component="ScrollViewContent"
      >
        {props.view.children}
      </div>
    </div>
  );
}

/**
 * `ScrollView` -- overflow-auto scroller with a flex content container.
 *
 * The scroller takes the layout item props (`grow`, `self`, `width`,
 * `height`, `maxWidth`, `minHeight`), a `maxHeight` cap and a surface `kind`;
 * the content takes the spacing props (`gap`, `padding*`), `align` and
 * `fill`, and a screen `measure` (on the leading edge, or centered with
 * `measureAlign="center"`). Inside a padded shell the scroller bleeds under
 * the shell's edge padding (`flushEdge`) so the scrollbar sits flush with the
 * frame. Pass `onRefresh` on vertical scrollers to enable pull-to-refresh.
 */
export function ScrollView(props: ScrollViewProps): JSX.Element {
  const edge = useContentEdgePadding();
  const flush = () => scrollFlush(edge, props);
  const scroller = (
    <ScrollViewFrame view={props} flushContentClass={flush().contentClass} />
  );
  return (
    <Show when={flush().wrapperClass} fallback={scroller}>
      {(wrapperClass) => (
        <div class={wrapperClass()} style={flush().wrapperStyle}>
          {scroller}
        </div>
      )}
    </Show>
  );
}
