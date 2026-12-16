import type { JSX } from '@solidjs/web';
import { FloatingActionClearance } from '../floating-action-clearance/index';
import { useClaimCollectionRefresh } from '../pull-to-refresh/index';
import type { VirtualListProps } from '../virtual-list/index';
import { VirtualList } from '../virtual-list/index';

export type ScreenBodyVirtualListProps<ItemT> = Omit<
  VirtualListProps<ItemT>,
  'grow'
>;

/**
 * Full-bleed `VirtualList` for nested lists inside a non-scrolling
 * `ScreenBase` body (replaces the RN `ScreenBodyFlatList` /
 * `ScreenBodyLegendList` pair).
 *
 * Relies on `ContentEdgePaddingProvider` from the body shell so the
 * scrollbar sits flush with the screen edge. It always grows into the body's
 * leftover height and claims any enclosing `CollectionScreen` pull-to-refresh
 * handler so pinned controls stay put while the list pulls.
 */
export function ScreenBodyVirtualList<ItemT>(
  props: ScreenBodyVirtualListProps<ItemT>
): JSX.Element {
  const collectionRefresh = useClaimCollectionRefresh();
  return (
    <div class="box flex-1 min-h-0">
      <VirtualList
        {...props}
        onRefresh={props.onRefresh ?? collectionRefresh()}
        grow
        footer={
          <>
            {props.footer}
            <FloatingActionClearance />
          </>
        }
        dataSet={{ component: 'ScreenBodyVirtualList', ...props.dataSet }}
      />
    </div>
  );
}
