import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { OutlineBranch, OutlineHeading } from '../heading/index';
import { MenuList } from '../menu-list/index';
import styles from '../screen-layouts.module.css';
import { createScreenSlot } from '../screen-slot';
import {
  MenuSectionLayoutProvider,
  useMenuSectionLayout,
} from './layout-context';

export { MenuSectionLayoutProvider, useMenuSectionLayout };

export type MenuSectionProps = {
  /** Section label above the rows, in sentence case. */
  title?: JSX.Element | undefined;
  /** Explanatory note under the rows. */
  footer?: JSX.Element | undefined;
  /**
   * Draw the footer as the panel's last row, in the caption role, instead
   * of loose text under it: for a note about the rows themselves (why the
   * only sign-in method cannot be removed), so it reads as part of them.
   */
  footerInside?: boolean | undefined;
  /**
   * What the group is for, in one short line under its label, at every
   * width: in the label's own column on a desktop menu screen, between the
   * label and the rows elsewhere. Leave it out when the label says it all.
   */
  description?: JSX.Element | undefined;
  children: JSX.Element;
  /** Hairline separators between rows. Defaults to `true`. */
  separator?: boolean | undefined;
  /**
   * The children draw their own panel, such as an `InlineVirtualList` with
   * `panel` for a long list: the section adds only its label and footer.
   */
  ownPanel?: boolean | undefined;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
};

function MenuSectionRows(
  props: Pick<
    MenuSectionProps,
    'children' | 'separator' | 'footer' | 'footerInside' | 'ownPanel'
  >
): JSX.Element {
  const footer = createScreenSlot(() =>
    props.ownPanel && props.footerInside ? undefined : props.footer
  );
  return (
    <>
      <Show
        when={props.ownPanel !== true}
        fallback={<div class="box min-w-0">{props.children}</div>}
      >
        <MenuList separator={props.separator}>
          {props.children}
          <Show when={props.footerInside === true && footer.present()}>
            <p
              class="text textCaption px-4 py-3"
              {...dataAttrs({
                component: 'MenuSectionFooter',
                placement: 'inside',
              })}
            >
              {footer.content()}
            </p>
          </Show>
        </MenuList>
      </Show>
      <Show when={props.footerInside !== true && footer.present()}>
        <p class={`text textCaption ${styles['sectionNote']}`}>
          {footer.content()}
        </p>
      </Show>
    </>
  );
}

type MenuSectionSlot = ReturnType<typeof createScreenSlot>;

function MenuSectionHead(props: {
  readonly title: MenuSectionSlot;
  readonly description: MenuSectionSlot;
}): JSX.Element {
  return (
    <Show when={props.title.present() || props.description.present()}>
      <div class="box gap-1">
        <Show when={props.title.present()}>
          <OutlineHeading class="text textSectionLabel line-clamp-1">
            {props.title.content()}
          </OutlineHeading>
        </Show>
        <Show when={props.description.present()}>
          <p class={`text textCaption ${styles['sectionNote']}`}>
            {props.description.content()}
          </p>
        </Show>
      </div>
    </Show>
  );
}

export function MenuSection(props: MenuSectionProps): JSX.Element {
  const layout = useMenuSectionLayout();
  const title = createScreenSlot(() => props.title);
  const description = createScreenSlot(() => props.description);
  const rows = (): JSX.Element => (
    <MenuSectionRows
      separator={props.separator}
      footer={props.footer}
      footerInside={props.footerInside}
      ownPanel={props.ownPanel}
    >
      <OutlineBranch titled={title.present()}>{props.children}</OutlineBranch>
    </MenuSectionRows>
  );
  return (
    <Show
      when={layout() === 'aside'}
      fallback={
        <section
          class="box gap-2"
          {...dataAttrs({ component: 'MenuSection', ...props.dataSet })}
        >
          <MenuSectionHead title={title} description={description} />
          {rows()}
        </section>
      }
    >
      <section
        class={styles['sectionAside']}
        {...dataAttrs({
          component: 'MenuSection',
          layout: 'aside',
          ...props.dataSet,
        })}
      >
        <div class={styles['sectionAsideLabel']}>
          <Show when={title.present()}>
            <OutlineHeading class="text textSectionLabel">
              {title.content()}
            </OutlineHeading>
          </Show>
          <Show when={description.present()}>
            <p class={`text textCaption ${styles['sectionNote']}`}>
              {description.content()}
            </p>
          </Show>
        </div>
        <div class="box gap-2 min-w-0">{rows()}</div>
      </section>
    </Show>
  );
}

export type MenuSectionContentProps = {
  children: JSX.Element;
  dataSet?: ComponentDataSet | undefined;
};

/**
 * Content on a menu screen that is not a panel of rows (a copy field, an
 * action, a notice). On desktop it keeps to the rows' column, beside an
 * empty label cell, so it lines up with the sections around it.
 */
export function MenuSectionContent(
  props: MenuSectionContentProps
): JSX.Element {
  const layout = useMenuSectionLayout();
  return (
    <Show
      when={layout() === 'aside'}
      fallback={
        <div
          class="box gap-2"
          {...dataAttrs({ component: 'MenuSectionContent', ...props.dataSet })}
        >
          {props.children}
        </div>
      }
    >
      <div
        class={styles['sectionAside']}
        {...dataAttrs({
          component: 'MenuSectionContent',
          layout: 'aside',
          ...props.dataSet,
        })}
      >
        <div class={styles['sectionAsideLabel']} />
        <div class="box gap-2 min-w-0">{props.children}</div>
      </div>
    </Show>
  );
}
