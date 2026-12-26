import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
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

export { MenuSectionLayoutProvider };

export type MenuSectionProps = {
  /** Section label above the rows, in sentence case. */
  title?: JSX.Element | undefined;
  help?: JSX.Element;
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

type ScreenSlot = ReturnType<typeof createScreenSlot>;

function MenuSectionLabel(props: {
  readonly title: ScreenSlot;
  readonly help: ScreenSlot;
  readonly description: ScreenSlot;
  readonly class: string;
}): JSX.Element {
  return (
    <>
      <Show when={props.title.present()}>
        <Show
          when={props.help.present()}
          fallback={
            <OutlineHeading class={`text textSectionLabel ${props.class}`}>
              {props.title.content()}
            </OutlineHeading>
          }
        >
          <div class="box flex-row items-center gap-1">
            <OutlineHeading class="text textSectionLabel min-w-0 shrink">
              {props.title.content()}
            </OutlineHeading>
            {props.help.content()}
          </div>
        </Show>
      </Show>
      <Show when={props.description.present()}>
        <p class={`text textCaption ${styles['sectionNote']}`}>
          {props.description.content()}
        </p>
      </Show>
    </>
  );
}

export function MenuSection(props: MenuSectionProps): JSX.Element {
  const layout = useMenuSectionLayout();
  const help = createScreenSlot(() => props.help);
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
          <Show when={title.present() || description.present()}>
            <div class="box gap-1">
              <MenuSectionLabel
                title={title}
                help={help}
                description={description}
                class="line-clamp-1"
              />
            </div>
          </Show>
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
          <MenuSectionLabel
            title={title}
            help={help}
            description={description}
            class=""
          />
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
