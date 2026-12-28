import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { createMemo, For, children as resolveChildren } from 'solid-js';

export type MenuListProps = {
  children: JSX.Element;
  /** Claim the leftover height of a flex column (a screen body). */
  grow?: boolean | undefined;
  /** Hairline separators between rows. Defaults to `true`. */
  separator?: boolean | undefined;
  /** Keep the rows' room while they are not offered: `visibility: hidden` takes them out of sight, out of reach and out of the accessibility tree. */
  withheld?: boolean | undefined;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
};

/**
 * `MenuList` -- a panel of {@link MenuRow}s (`role="group"`).
 *
 * One surface with the panel radius, hairlines between rows inset to the
 * text column (`.panel` / `.panelItem` in `hosts.css`). It sits inside the
 * screen's edge padding like every other block, so a list lines up with the
 * copy around it. `grow` lets the panel claim a screen body's leftover
 * height.
 *
 * @example
 * ```tsx
 * <MenuList>
 *   <MenuRow title="Account" onClick={goAccount} />
 *   <MenuRow title="Appearance" onClick={goTheme} />
 * </MenuList>
 * ```
 */
export function MenuList(props: MenuListProps): JSX.Element {
  const resolved = resolveChildren(() => props.children);
  const rows = createMemo(() =>
    resolved
      .toArray()
      .filter((node) => node !== null && node !== undefined && node !== false)
  );
  return (
    <div
      class={[
        'panel',
        {
          panelPlain: props.separator === false,
          'flex-1': props.grow === true,
          invisible: props.withheld === true,
        },
      ]}
      {...dataAttrs({ component: 'MenuList', ...props.dataSet })}
      role="group"
    >
      <For each={rows()}>{(child) => <div class="panelItem">{child}</div>}</For>
    </div>
  );
}
