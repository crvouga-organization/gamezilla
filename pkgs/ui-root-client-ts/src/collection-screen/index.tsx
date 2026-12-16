import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import {
  CollectionRefreshProvider,
  createCollectionRefreshHost,
  PullToRefreshIndicator,
  pullToRefreshStyles,
  usePullToRefresh,
} from '../pull-to-refresh/index';
import { ScreenBase } from '../screen-base/index';
import type { ScreenBaseProps } from '../screen-base-types';
import styles from '../screen-layouts.module.css';
import { createScreenSlot } from '../screen-slot';
import { useLayoutMode } from '../use-layout-mode';

export type CollectionScreenProps = Pick<
  ScreenBaseProps,
  | 'screenId'
  | 'breadcrumbs'
  | 'actions'
  | 'keepsActionRow'
  | 'primaryAction'
  | 'footer'
  | 'dataSet'
  | 'renderActionsMenu'
  | 'onRefresh'
> & {
  /** Pinned search, filters, or notices above the independently scrolling list. */
  controls?: JSX.Element | undefined;
  /** A ScreenBodyVirtualList / ScreenBodyScrollView, or an empty/loading state. */
  children: JSX.Element;
  /**
   * Desktop context beside the list (a 320px column at the trailing edge):
   * what helps a person act on the collection, such as who is playing now
   * or what needs an answer. Desktop only; a phone shows the list alone, so
   * nothing here may be the only way to reach something.
   */
  aside?: JSX.Element | undefined;
};

function CollectionBodyArea(props: {
  readonly onRefresh: CollectionScreenProps['onRefresh'];
  readonly children: JSX.Element;
}): JSX.Element {
  const collectionRefresh = createCollectionRefreshHost(() => props.onRefresh);
  const fallbackPullEnabled = (): boolean =>
    props.onRefresh !== undefined && !collectionRefresh.claimed();
  const bodyPull = usePullToRefresh({
    onRefresh: () => props.onRefresh,
    enabled: fallbackPullEnabled,
  });
  return (
    <div
      ref={bodyPull.ref}
      class={[
        styles['collection'],
        { [pullToRefreshStyles['host'] ?? '']: fallbackPullEnabled() },
      ]}
      {...bodyPull.hostAttrs()}
      {...dataAttrs({ component: 'CollectionBody' })}
    >
      <PullToRefreshIndicator
        phase={bodyPull.phase()}
        distance={bodyPull.distance()}
        progress={bodyPull.progress()}
        armed={bodyPull.armed()}
      />
      <CollectionRefreshProvider host={collectionRefresh.host}>
        <div
          class={[
            styles['collection'],
            { [pullToRefreshStyles['content'] ?? '']: bodyPull.visible() },
          ]}
          style={bodyPull.contentStyle()}
          {...bodyPull.contentAttrs()}
        >
          {props.children}
        </div>
      </CollectionRefreshProvider>
    </div>
  );
}

/**
 * A viewport-sized collection; the list owns scrolling, filters stay
 * visible. On desktop every collection takes the whole content column from
 * the breadcrumb's edge (the `list` measure), so no collection stops short
 * of the others; an `aside` sits beside the list.
 */
export function CollectionScreen(props: CollectionScreenProps): JSX.Element {
  const controls = createScreenSlot(() => props.controls);
  const mode = useLayoutMode();
  const aside = createMemo(() => (mode() === 'wide' ? props.aside : undefined));
  return (
    <ScreenBase
      screenId={props.screenId}
      breadcrumbs={props.breadcrumbs}
      actions={props.actions}
      keepsActionRow={props.keepsActionRow}
      primaryAction={props.primaryAction}
      footer={props.footer}
      renderActionsMenu={props.renderActionsMenu}
      measure="list"
      dataSet={{ component: 'CollectionScreen', ...props.dataSet }}
      content={() => (
        <div
          class={[
            styles['collectionSplit'],
            { [styles['collectionSplitAside'] ?? '']: !!aside() },
          ]}
        >
          <div class={styles['collection']}>
            <Show when={controls.present()}>
              <div
                class={`${styles['fixed']} gap-2`}
                {...dataAttrs({ component: 'CollectionControls' })}
              >
                {controls.content()}
              </div>
            </Show>
            <CollectionBodyArea onRefresh={props.onRefresh}>
              {props.children}
            </CollectionBodyArea>
          </div>
          <Show when={aside()}>
            {(node) => (
              <aside
                class={styles['collectionAside']}
                {...dataAttrs({ component: 'CollectionAside' })}
              >
                {node()}
              </aside>
            )}
          </Show>
        </div>
      )}
    />
  );
}
