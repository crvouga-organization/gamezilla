import { formatCompactNumber } from '@platform/intl-format-client/compact-number';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { componentId } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { Badge, type BadgeIntent } from '../badge/index';

export type BadgedIconProps = {
  /** The icon. */
  children: JSX.Element;
  /** A count, or a short mark; unset, empty or zero shows the bare icon. */
  badge?: number | string | undefined;
  /** Defaults to `brand`. */
  intent?: BadgeIntent | undefined;
};

/**
 * `BadgedIcon` -- an icon with a short count or mark on its top end corner
 * (an unread count on a bell). The mark takes no room of its own, so nothing
 * moves when a count comes, grows or goes. Up to three characters ("99+")
 * stand centred on the corner; a longer mark grows away from the icon.
 * Leave a label beside it one small space more than beside a bare icon.
 *
 * A number `badge` is a count: compact from 1,000 in the person's locale
 * (`12.4K`), and zero shows the bare icon. A string is shown as given (`99+`).
 * The count is decoration: say it in the accessible name of the control the
 * icon sits in.
 *
 * @example
 * ```tsx
 * <BadgedIcon badge={unread()}>
 *   <BellIcon size={24} />
 * </BadgedIcon>
 * ```
 */
export function BadgedIcon(props: BadgedIconProps): JSX.Element {
  const { i18n } = useLingui();
  const text = (): string => {
    const badge = props.badge;
    if (typeof badge === 'number') {
      return badge === 0 ? '' : formatCompactNumber(badge, i18n().locale);
    }
    return badge ?? '';
  };
  const hasBadge = (): boolean => text().length > 0;
  return (
    <span
      class="box relative shrink-0 w-fit"
      data-component={componentId('BadgedIcon')}
    >
      {props.children}
      <Show when={hasBadge()}>
        <span
          class="box flex-row justify-center absolute -top-1 start-full -ms-3.5 w-max min-w-7"
          aria-hidden="true"
        >
          <Badge
            label={text()}
            intent={props.intent ?? 'brand'}
            tone="solid"
            size="sm"
          />
        </span>
      </Show>
    </span>
  );
}
