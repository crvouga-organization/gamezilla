import { createSteadyEffect } from '@platform/clock-client/steady';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import { pushEscapeDismissHandler } from '@platform/ui-shared/escape-dismiss-stack';
import { nextMenuItemIndex } from '@platform/ui-shared/floating-menu-keyboard';
import type { JSX } from '@solidjs/web';
import { definePrimitive } from '@ui-sdk/core';
import { createParts } from '@ui-sdk/solid/primitive';
import {
  createMemo,
  createSignal,
  createUniqueId,
  For,
  flush,
  Show,
} from 'solid-js';
import type {
  FloatingMenuContent,
  FloatingMenuContentRow,
  FloatingMenuItemRow,
} from '../floating-menu-content';
import {
  FloatingMenuDivider,
  FloatingMenuHeader,
  FloatingMenuItem,
} from '../floating-menu-parts/index';
import type {
  FloatingMenuInsets,
  FloatingMenuPlacement,
} from '../floating-menu-position';
import {
  estimateFloatingMenuHeight,
  floatingMenuBounds,
} from '../floating-menu-position';
import {
  cancelFocusWithin,
  focusedElement,
  useMoveFocusAfterPaint,
} from '../move-focus';
import { OnColorReset } from '../on-color-context/index';
import type { LayoutRect } from '../portal-host-frame';
import { measureHostFrame, windowRectToHostLocal } from '../portal-host-frame';
import { createPresence } from '../presence';
import {
  SurfaceStackSlot,
  useIsTopSurface,
  useSurfaceStackHostFrame,
} from '../surface-stack/index';
import { useThemeLayout, useUiCue } from '../theme-context/index';

export const FLOATING_MENU_DEFAULT_WIDTH = 260;

const ELEMENT_LAYOUT_EVENT = 'ui-testing:element-layout';

const NO_INSETS: FloatingMenuInsets = { top: 0, bottom: 0 };

type FloatingMenuAnchor = LayoutRect | HTMLElement | null;

export type FloatingMenuProps = {
  open: boolean;
  onClose: () => void;
  anchor: FloatingMenuAnchor;
  /** Static placement. Defaults to `bottom-end`. */
  placement?: FloatingMenuPlacement | undefined;
  /** Safe-area insets to keep clear of. Defaults to none. */
  insets?: FloatingMenuInsets | undefined;
  width?: number | undefined;
  /** Panel body: optional header + rows (items and dividers). */
  content: FloatingMenuContent;
  /** Accessible name for the menu. */
  label?: string | undefined;
  /**
   * One plain sentence in a card of its own under the menu, outside its
   * items: why an item could not do what it offered. The caller says it
   * aloud through a status region that outlives the menu.
   */
  notice?: string | undefined;
  /** Stable surface-stack id. Defaults to a generated unique id. */
  stackId?: string | undefined;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
};

function resolveAnchorRect(anchor: FloatingMenuAnchor): LayoutRect | null {
  if (anchor === null) return null;
  return anchor instanceof Element ? measureHostFrame(anchor) : anchor;
}

function menuItems(host: HTMLElement): HTMLElement[] {
  const nodes = host.querySelectorAll<HTMLElement>(
    '[role="menuitem"]:not(:disabled)'
  );
  return Array.from(nodes);
}

const floatingMenuHost = definePrimitive({
  name: 'popover',
  options: {
    active: 'boolean',
    onDismiss: 'callback',
  },
  state: (_options: { active: boolean; onDismiss?: () => void }) => ({
    open: true,
  }),
  api: (context) => ({
    setOpen(next: unknown) {
      if (next !== false) return;
      const options = context.options();
      if (!options.active || options.onDismiss === undefined) return;
      context.store.set({ open: false });
      options.onDismiss();
      flush();
      if (context.element('root')?.isConnected) {
        context.store.set({ open: true });
      }
    },
  }),
  agent: { actions: ['setOpen'] },
  slots: (slot) => ({
    root: slot({
      attrs: () => ({ role: 'menu', 'data-open': '' }),
    }),
  }),
});

const { Root: FloatingMenuHost } = createParts(floatingMenuHost, {
  root: 'div',
});

function useMenuFocus(
  host: () => HTMLElement | undefined,
  active: () => boolean,
  onClose: () => void
): void {
  const moveFocus = useMoveFocusAfterPaint();
  createSteadyEffect(createMemo(active), (isActive) => {
    const el = host();
    if (!isActive || el === undefined) return undefined;
    const focused = focusedElement(document);
    const previous = focused instanceof HTMLElement ? focused : null;
    moveFocus(menuItems(el)[0] ?? el, { preventScroll: true });
    const unsubscribe = pushEscapeDismissHandler(onClose, () => el.isConnected);
    return () => {
      unsubscribe();
      const now = focusedElement(document);
      if (now === null || now === document.body || el.contains(now))
        moveFocus(previous, { preventScroll: true });
      cancelFocusWithin(el);
    };
  });
}

function onMenuKeyDown(host: HTMLElement, ev: KeyboardEvent): void {
  const items = menuItems(host);
  const current =
    document.activeElement instanceof HTMLElement
      ? items.indexOf(document.activeElement)
      : -1;
  const next = nextMenuItemIndex({ key: ev.key, current, count: items.length });
  if (next === null) return;
  ev.preventDefault();
  items[next]?.focus();
}

function StableFloatingMenuRow(props: {
  id: string;
  rows: readonly FloatingMenuContentRow[];
  onSelect: (row: FloatingMenuItemRow) => void;
}): JSX.Element {
  const item = createMemo(() => {
    const row = props.rows.find((row) => row.id === props.id);
    return row?.type === 'item' ? row : undefined;
  });
  return (
    <Show when={item()} fallback={<FloatingMenuDivider />}>
      {(row) => <FloatingMenuItem row={row()} onSelect={props.onSelect} />}
    </Show>
  );
}

function FloatingMenuList(props: {
  content: FloatingMenuContent;
  label: string | undefined;
  headerId: string | undefined;
  active: boolean;
  onClose: () => void;
  setHost: (el: HTMLElement | undefined) => void;
}): JSX.Element {
  const cue = useUiCue();
  return (
    <FloatingMenuHost
      active={props.active}
      onDismiss={() => props.onClose()}
      class="box"
      ref={(el) => {
        props.setHost(el);
      }}
      aria-label={props.label}
      aria-labelledby={props.label === undefined ? props.headerId : undefined}
      aria-describedby={props.label === undefined ? undefined : props.headerId}
      tabindex={-1}
      onKeyDown={(ev) => onMenuKeyDown(ev.currentTarget, ev)}
    >
      <For each={props.content.rows.map((row) => row.id)}>
        {(id) => (
          <StableFloatingMenuRow
            id={id}
            rows={props.content.rows}
            onSelect={(row) => {
              cue(
                row.cue ??
                  (row.tone === 'destructive' ? 'press-destructive' : 'pick')
              );
              props.onClose();
              flush();
              row.onClick?.();
            }}
          />
        )}
      </For>
    </FloatingMenuHost>
  );
}

function FloatingMenuNoticeCard(props: {
  readonly notice: string | undefined;
}): JSX.Element {
  return (
    <Show when={props.notice}>
      {(notice) => (
        <p
          class="surfaceEnter text textCaption text-text-secondary mt-2 px-4 py-3 rounded-card border border-border bg-surface-overlay shadow-float"
          data-component="FloatingMenuNotice"
        >
          {notice()}
        </p>
      )}
    </Show>
  );
}

function FloatingMenuPanel(props: {
  position: ReturnType<typeof floatingMenuBounds>;
  placement: FloatingMenuPlacement;
  content: FloatingMenuContent;
  label: string | undefined;
  notice: string | undefined;
  active: boolean;
  endingStyle: '' | undefined;
  onClose: () => void;
}): JSX.Element {
  const headerId = createUniqueId();
  let hostEl: HTMLElement | undefined;
  useMenuFocus(
    () => hostEl,
    () => props.active,
    () => props.onClose()
  );

  return (
    <div
      class="box absolute z-1 overflow-y-auto overscroll-contain rounded-card"
      style={{
        top: `${props.position.top}px`,
        left: `${props.position.left}px`,
        width: `${props.position.width}px`,
        'max-height': `${props.position.maxHeight}px`,
      }}
      {...dataAttrs({ component: 'FloatingMenuPanel' })}
    >
      <OnColorReset>
        <div
          class="box surfaceEnter rounded-card border border-border py-2 bg-surface-overlay shadow-float"
          data-component="FloatingMenuCard"
          data-placement={props.placement}
          data-ending-style={props.endingStyle}
        >
          <Show when={props.content.header}>
            {(header) => <FloatingMenuHeader id={headerId} header={header()} />}
          </Show>
          <FloatingMenuList
            content={props.content}
            label={props.label}
            headerId={props.content.header === undefined ? undefined : headerId}
            active={props.active}
            onClose={props.onClose}
            setHost={(el) => {
              hostEl = el;
            }}
          />
        </div>
        <FloatingMenuNoticeCard notice={props.notice} />
      </OnColorReset>
    </div>
  );
}

function createFloatingMenuAnchor(args: {
  props: FloatingMenuProps;
  hostFrame: ReturnType<typeof useSurfaceStackHostFrame>;
}) {
  const { props, hostFrame } = args;
  const [layoutEpoch, setLayoutEpoch] = createSignal(0);
  const openAnchor = (): Element | undefined => {
    const anchor = props.anchor;
    return props.open && anchor instanceof Element ? anchor : undefined;
  };
  createSteadyEffect(openAnchor, (anchor) => {
    if (anchor === undefined) return undefined;
    const bump = (): void => {
      setLayoutEpoch((n) => n + 1);
    };
    anchor.addEventListener(ELEMENT_LAYOUT_EVENT, bump);
    return () => anchor.removeEventListener(ELEMENT_LAYOUT_EVENT, bump);
  });
  const localAnchor = createMemo((): LayoutRect | null => {
    layoutEpoch();
    if (!props.open) return null;
    const rect = resolveAnchorRect(props.anchor);
    return rect === null ? null : windowRectToHostLocal(rect, hostFrame());
  });
  const heldAnchor = createMemo(
    (prev: LayoutRect | null | undefined): LayoutRect | null =>
      localAnchor() ?? prev ?? null
  );
  const presence = createPresence(() => localAnchor() !== null, {
    open: 'menu-open',
  });
  const shownAnchor = (): LayoutRect | null =>
    presence.mounted() ? heldAnchor() : null;
  return { presence, shownAnchor };
}

/**
 * `FloatingMenu` -- anchored popover panel (surface-stack layer + an
 * invisible outside-click layer).
 *
 * Floats above the content without dimming it: the `surface-overlay` fill,
 * one hairline, the card radius (12) and the one `shadow-float`. It fades in
 * and settles 4px over 150ms (`.surfaceEnter`) and fades back out on close,
 * held at its last spot by {@link createPresence}; reduced motion shows and
 * hides it at once.
 *
 * Content is prop-driven via {@link FloatingMenuContent}. The anchor is a
 * window-space rect (or the trigger element, measured on open) converted to
 * surface-host coordinates with {@link windowRectToHostLocal}. Placement is
 * a static prop (default `bottom-end`); the panel clamps to edges and does
 * not auto-flip.
 *
 * Accessibility: `role="menu"` with `role="menuitem"` rows, focus moves to
 * the first item on open and returns to the trigger on close, arrow keys /
 * Home / End rove between enabled items, Escape (topmost surface only),
 * outside click, and item selection all close the menu.
 */
export function FloatingMenu(props: FloatingMenuProps): JSX.Element {
  const generatedId = createUniqueId();
  const surfaceId = (): string => props.stackId ?? `menu-${generatedId}`;
  const isTop = useIsTopSurface(surfaceId);
  const hostFrame = useSurfaceStackHostFrame();
  const layout = useThemeLayout();
  const { presence, shownAnchor } = createFloatingMenuAnchor({
    props,
    hostFrame,
  });
  const width = (): number => props.width ?? FLOATING_MENU_DEFAULT_WIDTH;
  const position = (anchor: LayoutRect) => {
    const host = hostFrame();
    return floatingMenuBounds({
      anchor,
      menuHeight: estimateFloatingMenuHeight(props.content),
      menuWidth: width(),
      insets: props.insets ?? NO_INSETS,
      placement: props.placement ?? 'bottom-end',
      viewport: {
        width: host.width > 0 ? host.width : layout.layout().width,
        height: host.height > 0 ? host.height : layout.layout().height,
      },
    });
  };
  return (
    <Show when={shownAnchor()}>
      {(anchor) => (
        <SurfaceStackSlot id={surfaceId()} visible>
          <div
            class="box absolute inset-0 flex-1"
            {...dataAttrs({ component: 'FloatingMenu', ...props.dataSet })}
            ref={presence.ref}
            data-ending-style={presence.endingStyle()}
            inert={presence.ending()}
          >
            <div
              class="box absolute inset-0 bg-transparent"
              data-component="FloatingMenuBackdrop"
              aria-hidden="true"
              onClick={() => props.onClose()}
            />
            <FloatingMenuPanel
              position={position(anchor())}
              placement={props.placement ?? 'bottom-end'}
              content={props.content}
              label={props.label}
              notice={props.notice}
              active={isTop() && !presence.ending()}
              endingStyle={presence.endingStyle()}
              onClose={props.onClose}
            />
          </div>
        </SurfaceStackSlot>
      )}
    </Show>
  );
}
