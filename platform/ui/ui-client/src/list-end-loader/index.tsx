import { createSteadyEffect } from '@platform/clock-client/steady';
import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { componentDataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { nearestAncestor } from '../scroll';
import { Spinner } from '../spinner/index';

export type ListEndLoaderProps = {
  /** Asks for the next page. Called whenever the loader is near the viewport. */
  onReach: () => void;
  /**
   * How many rows the list holds. Rows arriving while the loader is still in
   * view ask for the page after them, until the loader leaves the viewport or
   * the parent removes it.
   */
  loadedCount: number;
  /** Accessible name of the spinner. Defaults to a localized "Loading…". */
  label?: string | undefined;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
};

const PRELOAD_AHEAD = '100% 0px';

function scrollsVertically(at: HTMLElement): boolean {
  const overflow = getComputedStyle(at).overflowY;
  return overflow === 'auto' || overflow === 'scroll';
}

function watchNearViewport(
  element: HTMLElement,
  reached: () => void
): () => void {
  if (typeof IntersectionObserver === 'undefined') return () => undefined;
  let watching = true;
  const observer = new IntersectionObserver(
    (entries) => {
      if (watching && entries.some((entry) => entry.isIntersecting)) reached();
    },
    {
      root: nearestAncestor(element, scrollsVertically),
      rootMargin: PRELOAD_AHEAD,
    }
  );
  observer.observe(element);
  return () => {
    watching = false;
    observer.disconnect();
  };
}

/**
 * `ListEndLoader` -- the end of a list that has more to come: one small
 * spinner, and no button. A list shows it only while pages remain; when the
 * last page has arrived the parent removes it, so the spinner never rests
 * under a finished list.
 *
 * It asks for the next page once it comes within a screenful of the visible
 * area, so a page is usually on the device before the person scrolls to it.
 * Rows that arrive while it is still in view ask for the page after, so a short
 * list fills the screen on its own. Each page has its own loader: the rows
 * take its place, and the page after gets a new one below them.
 *
 * @example
 * ```tsx
 * <Show when={hasMore()}>
 *   <ListEndLoader loadedCount={rows().length} onReach={loadNextPage} />
 * </Show>
 * ```
 */
export function ListEndLoader(props: ListEndLoaderProps): JSX.Element {
  const page = createMemo(() => ({ after: props.loadedCount }));
  return (
    <Show when={page()} keyed>
      {(_) => <PageLoader {...props} />}
    </Show>
  );
}

function PageLoader(props: ListEndLoaderProps): JSX.Element {
  const active = useScreenActive();
  let element: HTMLDivElement | undefined;
  createSteadyEffect(active, (visible) => {
    if (!visible || element === undefined) return undefined;
    return watchNearViewport(element, () => props.onReach());
  });
  return (
    <div
      ref={(el) => {
        element = el;
      }}
      class="box items-center py-4"
      {...componentDataAttrs('ListEndLoader', props.dataSet)}
    >
      <Spinner size="md" label={props.label} />
    </div>
  );
}

/** Keeps the list-end slot after the last page, without a spinner. */
export function ListEndReserve(props: {
  readonly dataSet?: ComponentDataSet | undefined;
}): JSX.Element {
  return (
    <div
      class="box items-center py-4"
      aria-hidden="true"
      {...componentDataAttrs('ListEndReserve', props.dataSet)}
    >
      <span class="box size-6" />
    </div>
  );
}
