import type { JSX } from '@solidjs/web';
import { FloatingActionClearance } from '../floating-action-clearance/index';
import { useClaimCollectionRefresh } from '../pull-to-refresh/index';
import type { ScrollViewProps } from '../scroll-view/index';
import { ScrollView } from '../scroll-view/index';

export type ScreenBodyScrollViewProps = Omit<
  ScrollViewProps,
  'grow' | 'class' | 'contentClass' | 'contentStyle' | 'tabindex'
>;

/**
 * Full-bleed `ScrollView` for nested lists inside a non-scrolling
 * `ScreenBase` body.
 *
 * Relies on `ContentEdgePaddingProvider` from the body shell so the
 * scrollbar sits flush with the screen edge. Prefer `ScreenBase` `scroll`
 * when the whole body scrolls; use this when sticky chrome sits above a
 * scrolling list. It always grows into the body's leftover height, and
 * ends with the room a floating action button covers, so its last row is
 * never hidden under the FAB. Claims any enclosing `CollectionScreen`
 * pull-to-refresh handler so pinned filters stay put while the list pulls.
 */
export function ScreenBodyScrollView(
  props: ScreenBodyScrollViewProps
): JSX.Element {
  const collectionRefresh = useClaimCollectionRefresh(
    () => props.horizontal !== true
  );
  return (
    <div class="box flex-1 min-h-0">
      <ScrollView
        {...props}
        onRefresh={props.onRefresh ?? collectionRefresh()}
        grow
        restorePosition
        dataSet={{ component: 'ScreenBodyScrollView', ...props.dataSet }}
      >
        {props.children}
        <FloatingActionClearance />
      </ScrollView>
    </div>
  );
}
