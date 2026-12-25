import {
  type ComponentDataSet,
  componentId,
} from '@platform/ui-shared/component-id';
import { pushEscapeDismissHandler } from '@platform/ui-shared/escape-dismiss-stack';
import { collectTabbable } from '@platform/ui-shared/focus-trap-logic';
import type { JSX } from '@solidjs/web';
import { PopoverContent, Popover as SdkPopover } from '@ui-sdk/solid/popover';
import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  onSettled,
  Show,
  untrack,
} from 'solid-js';
import type { FloatingMenuPlacement } from '../floating-menu-position';
import { floatingMenuBounds } from '../floating-menu-position';
import { ModalRoot } from '../modal-root/index';
import { observeElementResize } from '../observe-element-resize';
import { OnColorReset } from '../on-color-context/index';
import type { LayoutRect } from '../portal-host-frame';
import { measureHostFrame, windowRectToHostLocal } from '../portal-host-frame';
import { createPresence, endingStyleAttr } from '../presence';
import { ResponsiveSurfaceHeader } from '../responsive-surface-header/index';
import {
  SurfaceStackSlot,
  useSurfaceStackHostFrame,
} from '../surface-stack/index';
import { useThemeLayout } from '../theme-context/index';

export type PopoverTriggerProps = {
  readonly onPress: () => void;
  readonly 'aria-haspopup': 'dialog';
  readonly 'aria-expanded': boolean;
  readonly 'aria-controls': string | undefined;
};

export type PopoverSize = 'sm' | 'md' | 'lg';

export type PopoverProps = {
  /** The control that opens the panel. */
  trigger: (trigger: PopoverTriggerProps) => JSX.Element;
  /** Panel content. */
  children: JSX.Element;
  /** Accessible name of the panel. */
  label: string;
  openCue?: 'menu-open' | 'picker-open';
  anchorWidth?: 'content' | 'fill';
  /** Default `bottom-start`. */
  placement?: FloatingMenuPlacement | undefined;
  /** Default `md`. */
  size?: PopoverSize | undefined;
  /** Open state, when the caller owns it. */
  open?: boolean | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
  /** Rendered as `data-testid` on the panel. */
  testId?: string | undefined;
};

const WIDTH: Readonly<Record<PopoverSize, number>> = {
  sm: 240,
  md: 320,
  lg: 400,
};

const NO_INSETS = { top: 0, bottom: 0 };

type CloseReason = 'escape' | 'trigger' | 'outside';

function contains(root: Element | undefined, target: EventTarget | null) {
  return root !== undefined && target instanceof Node && root.contains(target);
}

function usePopoverLifecycle(args: {
  panel: () => HTMLElement | undefined;
  anchor: () => HTMLElement | undefined;
  close: (reason: CloseReason) => void;
}): void {
  createEffect(args.panel, (panel) => {
    if (panel === undefined) return undefined;
    if (!panel.contains(document.activeElement))
      (collectTabbable(panel)[0] ?? panel).focus();
    const onPointerDown = (event: PointerEvent): void => {
      if (!panel.isConnected) return;
      if (contains(panel, event.target)) return;
      if (contains(args.anchor(), event.target)) return;
      args.close('outside');
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    const unsubscribe = pushEscapeDismissHandler(
      () => args.close('escape'),
      () => panel.isConnected
    );
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      unsubscribe();
    };
  });
}

function popoverViewport(
  host: { readonly width: number; readonly height: number },
  layoutSize: { readonly width: number; readonly height: number }
): { readonly width: number; readonly height: number } {
  return {
    width: host.width > 0 ? host.width : layoutSize.width,
    height: host.height > 0 ? host.height : layoutSize.height,
  };
}

function popoverGeometry(args: {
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

function popoverStyle(geometry: {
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

type PopoverPanelProps = {
  id: string;
  label: string;
  width: number;
  anchor: LayoutRect;
  placement: FloatingMenuPlacement;
  testId: string | undefined;
  ending: boolean;
  ref: (el: HTMLElement | undefined) => void;
  presenceRef: (el: HTMLElement) => void;
  children: JSX.Element;
};

function PopoverPanel(props: PopoverPanelProps): JSX.Element {
  const hostFrame = useSurfaceStackHostFrame();
  const layout = useThemeLayout();
  const [height, setHeight] = createSignal(0);
  let panel: HTMLDivElement | undefined;
  onSettled(() => {
    if (panel === undefined) return undefined;
    const element = panel;
    const measure = (): void => {
      const border = element.offsetHeight - element.clientHeight;
      setHeight(element.scrollHeight + border);
    };
    measure();
    props.ref(element);
    const stop = observeElementResize(element, measure);
    return () => {
      stop();
      props.ref(undefined);
    };
  });
  const geometry = () =>
    popoverGeometry({
      anchor: props.anchor,
      placement: props.placement,
      requestedWidth: props.width,
      menuHeight: height(),
      viewport: popoverViewport(hostFrame(), layout.layout()),
    });
  return (
    <div
      class="box absolute inset-0 boxNone"
      ref={props.presenceRef}
      data-ending-style={endingStyleAttr(props.ending)}
      inert={props.ending}
    >
      <OnColorReset>
        <PopoverContent
          inline
          initialFocus="none"
          finalFocus="none"
          ref={(el) => {
            panel = el;
          }}
          class="box surfaceEnter absolute z-1 overflow-y-auto p-ui-lg gap-ui-md rounded-card border border-border bg-surface-overlay shadow-float outline-none"
          style={popoverStyle(geometry())}
          id={props.id}
          data-testid={props.testId}
          data-component={componentId('Popover')}
          aria-label={props.label}
          tabindex={-1}
        >
          {props.children}
        </PopoverContent>
      </OnColorReset>
    </div>
  );
}

function popoverTrigger(args: {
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

function PopoverPanelSlot(props: {
  id: string;
  rect: LayoutRect;
  label: string;
  size: PopoverSize | undefined;
  anchorWidth: PopoverProps['anchorWidth'];
  placement: FloatingMenuPlacement | undefined;
  testId: string | undefined;
  ending: boolean;
  setPanel: (el: HTMLElement | undefined) => void;
  presenceRef: (el: HTMLElement) => void;
  children: JSX.Element;
}): JSX.Element {
  return (
    <SurfaceStackSlot id={props.id} visible>
      <PopoverPanel
        id={props.id}
        label={props.label}
        width={
          props.anchorWidth === 'fill'
            ? Math.max(WIDTH[props.size ?? 'sm'], props.rect.width)
            : WIDTH[props.size ?? 'md']
        }
        anchor={props.rect}
        placement={props.placement ?? 'bottom-start'}
        testId={props.testId}
        ending={props.ending}
        ref={props.setPanel}
        presenceRef={props.presenceRef}
      >
        {props.children}
      </PopoverPanel>
    </SurfaceStackSlot>
  );
}

function createPopoverPresence(args: {
  anchor: () => HTMLElement | undefined;
  open: () => boolean;
  hostFrame: ReturnType<typeof useSurfaceStackHostFrame>;
  openCue: () => PopoverProps['openCue'];
}) {
  const anchorRect = createMemo((): LayoutRect | null => {
    const el = args.anchor();
    if (!args.open() || el === undefined) return null;
    return windowRectToHostLocal(
      measureHostFrame(collectTabbable(el)[0] ?? el),
      args.hostFrame()
    );
  });
  const heldRect = createMemo(
    (prev: LayoutRect | null | undefined): LayoutRect | null =>
      anchorRect() ?? prev ?? null
  );
  const presence = createPresence(() => anchorRect() !== null, {
    get open() {
      return args.openCue() ?? 'menu-open';
    },
  });
  const shownRect = (): LayoutRect | null =>
    presence.mounted() ? heldRect() : null;
  return { presence, shownRect };
}

function createPopoverOpenState(props: PopoverProps) {
  const [own, setOwn] = createSignal(untrack(() => props.open ?? false));
  const open = (): boolean => props.open ?? own();
  const setOpen = (next: boolean): void => {
    setOwn(next);
    props.onOpenChange?.(next);
  };
  return { open, setOpen };
}

function PopoverTriggerView(props: {
  trigger: (trigger: PopoverTriggerProps) => JSX.Element;
  triggerProps: PopoverTriggerProps;
}): JSX.Element {
  return <>{props.trigger(props.triggerProps)}</>;
}

function PopoverAnchor(props: {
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

/** Opens a labelled panel next to the control that triggered it. */
export function Popover(props: PopoverProps): JSX.Element {
  const id = `popover-${createUniqueId()}`;
  const hostFrame = useSurfaceStackHostFrame();
  const [panel, setPanel] = createSignal<HTMLElement | undefined>();
  const [anchor, setAnchor] = createSignal<HTMLElement | undefined>();
  const { open, setOpen } = createPopoverOpenState(props);
  const close = (reason: CloseReason): void => {
    if (!open()) return;
    setOpen(false);
    const el = anchor();
    if (reason !== 'outside' && el !== undefined) {
      (collectTabbable(el)[0] ?? el).focus();
    }
  };
  const { presence, shownRect } = createPopoverPresence({
    anchor,
    open,
    hostFrame,
    openCue: () => props.openCue,
  });
  usePopoverLifecycle({
    panel: () => (presence.ending() ? undefined : panel()),
    anchor,
    close,
  });
  const trigger = popoverTrigger({ id, open, close, setOpen });
  return (
    <SdkPopover
      open={open()}
      modal={false}
      dismissible={false}
      onOpenChange={(next) => (next ? setOpen(true) : close('trigger'))}
    >
      <PopoverAnchor
        anchorWidth={props.anchorWidth}
        setAnchor={setAnchor}
        trigger={props.trigger}
        triggerProps={trigger}
      />
      <Show when={shownRect()}>
        {(rect) => (
          <PopoverPanelSlot
            id={id}
            rect={rect()}
            label={props.label}
            size={props.size}
            anchorWidth={props.anchorWidth}
            placement={props.placement}
            testId={props.testId}
            ending={presence.ending()}
            setPanel={setPanel}
            presenceRef={presence.ref}
          >
            {props.children}
          </PopoverPanelSlot>
        )}
      </Show>
    </SdkPopover>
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
    const bounds = popoverGeometry({
      anchor,
      viewport,
      placement: 'bottom-start',
      requestedWidth: WIDTH.md,
      menuHeight: height(),
    });
    if (height() <= Math.min(bounds.maxHeight, viewport.height / 2))
      return bounds;
    const maxHeight = Math.max(0, viewport.height - 32);
    return {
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
        class="box scrimEnter absolute inset-0 bg-scrim"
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
        class="box surfaceEnter absolute overflow-y-auto p-ui-lg rounded-card border border-border bg-surface-overlay shadow-float"
        style={popoverStyle(geometry())}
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
