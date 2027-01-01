import { useLingui } from '@platform/lingui-solid-client/macro';
import { LoadingShape } from '@platform/ui-client/loading-state';
import { MenuRow } from '@platform/ui-client/menu-row';
import { MenuSection } from '@platform/ui-client/menu-section';
import { StackVertical } from '@platform/ui-client/stack';
import { VisuallyHidden } from '@platform/ui-client/visually-hidden';
import type { JSX } from '@solidjs/web';
import { For } from 'solid-js';
import type { Tracking } from './structure-policy';

const ARRIVING_ROWS = [0, 1, 2, 3] as const;

/** A list still on its way, in the shape of its rows. */
export function ArrivingRows(props: {
  caption: JSX.Element | undefined;
  dataSet: Tracking | undefined;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <StackVertical
      role="status"
      aria-busy
      dataSet={{ component: 'LoadingState', ...props.dataSet }}
    >
      <VisuallyHidden>{props.caption ?? t`Loading…`}</VisuallyHidden>
      <LoadingShape>
        <StackVertical aria-hidden>
          <MenuSection title={<span data-placeholder="short" />}>
            <For each={ARRIVING_ROWS}>
              {() => (
                <MenuRow
                  title={<span data-placeholder="long" />}
                  caption={<span data-placeholder="medium" />}
                />
              )}
            </For>
          </MenuSection>
        </StackVertical>
      </LoadingShape>
    </StackVertical>
  );
}
