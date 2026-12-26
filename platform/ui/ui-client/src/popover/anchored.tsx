import {
  type ComponentDataSet,
  componentId,
} from '@platform/ui-shared/component-id';
import { collectTabbable } from '@platform/ui-shared/focus-trap-logic';
import type { JSX } from '@solidjs/web';
import {
  createMemo,
  createSignal,
  createUniqueId,
  onSettled,
  Show,
} from 'solid-js';
import type { FloatingMenuPlacement } from '../floating-menu-position';
import { floatingMenuBounds } from '../floating-menu-position';
import { ModalRoot } from '../modal-root/index';
import { observeElementResize } from '../observe-element-resize';
import type { LayoutRect } from '../portal-host-frame';
import { measureHostFrame, windowRectToHostLocal } from '../portal-host-frame';
import { ResponsiveSurfaceHeader } from '../responsive-surface-header/index';
import { useSurfaceStackHostFrame } from '../surface-stack/index';
import { useThemeLayout } from '../theme-context/index';

import styles from '../tooltip/tooltip.module.css';
import type { PopoverProps, PopoverSize, PopoverTriggerProps } from './index';
export const WIDTH: Readonly<Record<PopoverSize, number>> = {
  sm: 240,
  md: 320,
  lg: 400,
};

const NO_INSETS = { top: 0, bottom: 0 };

export type CloseReason = 'escape' | 'trigger' | 'outside';

export function popoverViewport(
  host: { readonly width: number; readonly height: number },
  layoutSize: { readonly width: number; readonly height: number }
): { readonly width: number; readonly height: number } {
  return {
    width: host.width > 0 ? host.width : layoutSize.width,
    height: host.height > 0 ? host.height : layoutSize.height,
  };
}

export function popoverGeometry(args: {
  anchor: LayoutRect;
  placement: FloatingMenuPlacement;
  requestedWidth: number;
  menuHeight: number;
  viewport: { readonly width: number; readonly height: number };
}): {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly maxHeight: number;
} {
  return floatingMenuBounds({
    anchor: args.anchor,
    menuHeight: args.menuHeight,
    menuWidth: args.requestedWidth,
    insets: NO_INSETS,
    placement: args.placement,
    viewport: args.viewport,
  });
}

export function popoverStyle(geometry: {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly maxHeight: number;
}): JSX.CSSProperties {
  return {
    top: `${geometry.top}px`,
    left: `${geometry.left}px`,
    width: `${geometry.width}px`,
    'max-height': `${geometry.maxHeight}px`,
  };
}

export function popoverTrigger(args: {
  id: string;
  open: () => boolean;
  close: (reason: CloseReason) => void;
  setOpen: (next: boolean) => void;
}): PopoverTriggerProps {
  return {
    onPress: () => (args.open() ? args.close('trigger') : args.setOpen(true)),
    'aria-haspopup': 'dialog',
    get 'aria-expanded'() {
      return args.open();
    },
    get 'aria-controls'() {
      return args.open() ? args.id : undefined;
    },
  };
}

function PopoverTriggerView(props: {
  trigger: (trigger: PopoverTriggerProps) => JSX.Element;
  triggerProps: PopoverTriggerProps;
}): JSX.Element {
  return <>{props.trigger(props.triggerProps)}</>;
}

/** Wraps the trigger and reports its element for positioning and focus restoration. */
export function PopoverAnchor(props: {
  anchorWidth: PopoverProps['anchorWidth'];
  setAnchor: (el: HTMLElement) => void;
  trigger: (trigger: PopoverTriggerProps) => JSX.Element;
  triggerProps: PopoverTriggerProps;
}): JSX.Element {
  return (
    <span
      ref={props.setAnchor}
      class={
        props.anchorWidth === 'fill' ? 'box w-full' : 'inline-flex self-start'
      }
      data-component={componentId('PopoverAnchor')}
    >
      <PopoverTriggerView
        trigger={props.trigger}
        triggerProps={props.triggerProps}
      />
    </span>
  );
}

type HelpPopoverProps = {
  title: string;
  trigger: PopoverProps['trigger'];
  dataSet?: ComponentDataSet | undefined;
  children: JSX.Element;
};

function useHelpPosition(trigger: () => HTMLElement, height: () => number) {
  const frame = useSurfaceStackHostFrame();
  const layout = useThemeLayout();
  return createMemo(() => {
    const viewport = popoverViewport(frame(), layout.layout());
    const anchor = windowRectToHostLocal(measureHostFrame(trigger()), frame());
    const bounds = floatingMenuBounds({
      gap: 10,
      insets: NO_INSETS,
      anchor,
      viewport,
      placement: 'bottom-start',
      menuWidth: WIDTH.md,
      menuHeight: height(),
    });
    const x = anchor.x + anchor.width / 2;
    const y = anchor.y + anchor.height / 2;
    const spot = {
      '--spot-x': `${x}px`,
      '--spot-y': `${y}px`,
      '--spot-radius': `${Math.max(anchor.width, anchor.height) / 2}px`,
    };
    if (height() <= Math.min(bounds.maxHeight, viewport.height / 2))
      return {
        ...bounds,
        spot,
        side: bounds.top > y ? 'bottom' : 'top',
        offset: x - bounds.left,
      };
    const maxHeight = Math.max(0, viewport.height - 32);
    return {
      spot,
      side: undefined,
      offset: 0,
      width: bounds.width,
      left: (viewport.width - bounds.width) / 2,
      top: (viewport.height - Math.min(height(), maxHeight)) / 2,
      maxHeight,
    };
  });
}

function HelpPanel(props: {
  id: string;
  anchor: HTMLElement;
  title: string;
  close: () => void;
  children: JSX.Element;
}): JSX.Element {
  const [height, setHeight] = createSignal(0);
  let panel: HTMLDivElement | undefined;
  onSettled(() => {
    const element = panel;
    if (!element) return undefined;
    const measure = () => {
      setHeight(
        element.scrollHeight + element.offsetHeight - element.clientHeight
      );
    };
    measure();
    return observeElementResize(element, measure);
  });
  const geometry = useHelpPosition(() => props.anchor, height);
  return (
    <>
      <div
        class={`box scrimEnter absolute inset-0 bg-scrim ${styles['spotlight']}`}
        style={geometry().spot}
        data-component="ModalScrim"
        aria-hidden="true"
        onClick={() => props.close()}
      />
      <div
        ref={(el) => {
          panel = el;
        }}
        data-component="HelpPopover"
        id={props.id}
        data-side={geometry().side}
        class={`box surfaceEnter absolute p-ui-lg rounded-card border border-border bg-surface-overlay shadow-float ${geometry().side ? styles['point'] : 'overflow-y-auto'}`}
        style={{
          ...popoverStyle(geometry()),
          '--tip-x': `${geometry().offset}px`,
        }}
      >
        <ResponsiveSurfaceHeader title={props.title} onClose={props.close} />
        <div class="box gap-ui-md shrink-0">{props.children}</div>
      </div>
    </>
  );
}

/** Help owns the top modal layer even when invoked inside another picker. */
export function HelpPopover(props: HelpPopoverProps): JSX.Element {
  const id = `help-${createUniqueId()}`;
  const [anchor, setAnchor] = createSignal<HTMLElement>();
  const [open, setOpen] = createSignal(false);
  const close = () => {
    setOpen(false);
  };
  const trigger = popoverTrigger({
    id,
    open,
    close,
    setOpen(next) {
      const el = anchor();
      if (next && el) collectTabbable(el)[0]?.focus({ preventScroll: true });
      setOpen(next);
    },
  });
  return (
    <>
      <PopoverAnchor
        anchorWidth="content"
        setAnchor={setAnchor}
        trigger={props.trigger}
        triggerProps={trigger}
      />
      <ModalRoot
        visible={open()}
        onRequestClose={close}
        dataSet={props.dataSet}
      >
        <Show when={anchor()}>
          {(el) => (
            <HelpPanel
              id={id}
              anchor={collectTabbable(el())[0] ?? el()}
              title={props.title}
              close={close}
            >
              {props.children}
            </HelpPanel>
          )}
        </Show>
      </ModalRoot>
    </>
  );
}
