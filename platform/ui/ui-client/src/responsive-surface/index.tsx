import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { cssPx } from '@platform/ui-shared/css-px';
import type { ModalSize } from '@platform/ui-shared/modal-size';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import {
  CONTENT_EDGE_PADDING_STEP,
  ContentEdgePaddingProvider,
  SURFACE_BOTTOM_PADDING_STEP,
} from '../content-edge-padding/index';
import { surfaceEdge } from '../layout-props';
import { ModalBackdrop } from '../modal-backdrop/index';
import { ModalContent, useModalContentMaxHeight } from '../modal-content/index';
import { ModalRoot, type ModalRootProps } from '../modal-root/index';
import { OnColorReset } from '../on-color-context/index';
import {
  createPendingOperationScope,
  PendingOperationScopeContext,
  useConfirmNavigation,
} from '../pending-navigation';
import type { PresenceCues } from '../presence';
import { ResponsiveSurfaceHeader } from '../responsive-surface-header/index';
import { ScrollView } from '../scroll-view/index';
import { useLayoutMode } from '../use-layout-mode';

type ResponsiveSurfacePresentation = 'responsive' | 'modal';

export type ResponsiveSurfaceProps = {
  visible: boolean;
  onClose: () => void;
  kind?: ModalRootProps['kind'];
  /** The sound cues for opening and closing; a modal's by default. */
  cues?: PresenceCues | undefined;
  /**
   * When `true` (default), show the close icon and dismiss on backdrop /
   * Escape. When `false`, the surface stays until the app closes it.
   */
  closable?: boolean | undefined;
  /**
   * When `false`, clicks on the backdrop scrim are ignored while keeping Escape
   * and the close button active. Defaults to `true` when `closable` is enabled.
   */
  dismissOnBackdrop?: boolean | undefined;
  /** Optional title row above `children`; also names the dialog. */
  title?: JSX.Element | undefined;
  /** Interactive help beside the title, excluded from the dialog name. */
  help?: JSX.Element | undefined;
  /**
   * Modal width bucket on wide layouts. Default `medium`. Compact layouts
   * use the full width inside the 16px backdrop margin, unless `inset`.
   */
  size?: ModalSize | undefined;
  /** Content-sized by default; stable keeps a tabbed surface's frame in place. */
  height?: 'content' | 'stable' | 'full' | undefined;
  /**
   * Confirmations only: on compact layouts keep the `size` bucket with a
   * further inset, so stacked over a surface it reads as its own dialog.
   */
  inset?: boolean | undefined;
  /** Max height of the modal content in px (capped by the viewport). */
  maxHeight?: number | undefined;
  /**
   * Use modal for a focused decision. Content opens at the side on wide layouts
   * and at the bottom on compact layouts by default.
   */
  presentation?: ResponsiveSurfacePresentation | undefined;
  /**
   * Fixed pixel height for the body region (everything below the title). Use
   * when the body's content can swap between payloads of varying height so
   * the surface keeps a stable shape. Overflowing children are clipped; they
   * should provide their own internal scroll. Implies `scroll={false}`.
   */
  bodyHeight?: number | undefined;
  /**
   * When `true` (default), the body scrolls under a pinned header. When
   * `false`, the surface is a fixed flex column (overflow clipped); nest a
   * list scroller in `children` instead. Never nest a surface scroll with an
   * inner list scroll.
   */
  scroll?: boolean | undefined;
  /**
   * Stable id for the surface stack. Use for surfaces that remount while
   * overlays stay open so they restore under the overlay instead of stealing
   * the top slot.
   */
  stackId?: string | undefined;
  /** Accessible name fallback when `title` is omitted. */
  label?: string | undefined;
  /** `data-*` identifiers for the header close control. */
  closeDataSet?: ComponentDataSet | undefined;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
  children?: JSX.Element | undefined;
};

const SIDE_DRAWER_PADDING_STEP = 6;

function SurfaceBody(props: {
  bodyHeight: number | undefined;
  fill: boolean;
  children: JSX.Element;
}): JSX.Element {
  return (
    <Show
      when={props.bodyHeight}
      fallback={
        <Show when={props.fill} fallback={props.children}>
          <div class="box flex-1 min-h-0 shrink overflow-hidden">
            {props.children}
          </div>
        </Show>
      }
    >
      {(bodyHeight) => (
        <div
          class="box overflow-hidden"
          style={{ height: cssPx(bodyHeight()) }}
        >
          {props.children}
        </div>
      )}
    </Show>
  );
}

function surfaceScrolls(surface: ResponsiveSurfaceProps): boolean {
  return surface.bodyHeight === undefined && (surface.scroll ?? true);
}

function SheetGrabHandle(): JSX.Element {
  return (
    <div
      class="sheetGrabHandle"
      data-component="SheetGrabHandle"
      data-swipe-handle=""
      aria-hidden="true"
    >
      <span class="sheetGrabBar" />
    </div>
  );
}

function StaticSurfaceContent(props: {
  surface: ResponsiveSurfaceProps;
  showGrabHandle: boolean;
  isBottomSheet: boolean;
  header: JSX.Element;
}): JSX.Element {
  return (
    <>
      <Show when={props.showGrabHandle}>
        <SheetGrabHandle />
      </Show>
      {props.header}
      <SurfaceBody
        bodyHeight={props.surface.bodyHeight}
        fill={
          props.surface.bodyHeight !== undefined ||
          props.surface.scroll === false
        }
      >
        {props.surface.children}
      </SurfaceBody>
      <Show when={props.isBottomSheet}>
        <div class="box shrink-0 safeBottom" aria-hidden="true" />
      </Show>
    </>
  );
}

function SurfaceContent(props: {
  surface: ResponsiveSurfaceProps;
  scroll: boolean;
  showGrabHandle: boolean;
  isBottomSheet: boolean;
  isSideDrawer: boolean;
}): JSX.Element {
  const header = (): JSX.Element => (
    <ResponsiveSurfaceHeader
      title={props.surface.title}
      help={props.surface.help}
      onClose={props.surface.onClose}
      closable={props.surface.closable}
      closeDataSet={props.surface.closeDataSet}
    />
  );
  return (
    <Show
      when={props.scroll}
      fallback={
        <StaticSurfaceContent
          surface={props.surface}
          showGrabHandle={props.showGrabHandle}
          isBottomSheet={props.isBottomSheet}
          header={header()}
        />
      }
    >
      <div
        class={[
          'box',
          props.isSideDrawer
            ? 'px-6 pt-5'
            : ['px-4', props.showGrabHandle ? 'pt-1' : 'pt-4'],
        ]}
        data-component="ResponsiveSurfaceHeaderPad"
      >
        <Show when={props.showGrabHandle}>
          <SheetGrabHandle />
        </Show>
        {header()}
      </div>
      <ScrollView
        flushEdge={false}
        height="full"
        paddingX={props.isSideDrawer ? 'xl' : 'lg'}
        paddingBottom={props.isSideDrawer ? 'xl' : 'lg'}
      >
        {props.surface.children}
        <Show when={props.isBottomSheet}>
          <div class="box shrink-0 safeBottom" aria-hidden="true" />
        </Show>
      </ScrollView>
    </Show>
  );
}

function SurfaceChrome(props: {
  surface: ResponsiveSurfaceProps;
  maxHeight: number | undefined;
  showGrabHandle: boolean;
  isBottomSheet: boolean;
  isSideDrawer: boolean;
}): JSX.Element {
  const scroll = (): boolean => surfaceScrolls(props.surface);
  const shellStyle = (): JSX.CSSProperties =>
    props.maxHeight === undefined
      ? {}
      : { 'max-height': cssPx(props.maxHeight) };
  return (
    <ContentEdgePaddingProvider
      step={
        props.isSideDrawer
          ? SIDE_DRAWER_PADDING_STEP
          : CONTENT_EDGE_PADDING_STEP
      }
      bottomStep={
        props.isSideDrawer
          ? SIDE_DRAWER_PADDING_STEP
          : SURFACE_BOTTOM_PADDING_STEP
      }
    >
      <OnColorReset>
        <div
          class={[
            'box grow shrink min-h-0 overflow-hidden w-full',
            {
              'px-6 pt-5 pb-6': !scroll() && props.isSideDrawer,
              'px-4 pb-4': !scroll() && !props.isSideDrawer,
              'pt-4': !scroll() && !props.isSideDrawer && !props.showGrabHandle,
              'pt-1': !scroll() && !props.isSideDrawer && props.showGrabHandle,
              surfaceScrollShell: scroll(),
            },
          ]}
          data-component="ResponsiveSurfaceChrome"
          style={shellStyle()}
        >
          <SurfaceContent
            surface={props.surface}
            scroll={scroll()}
            showGrabHandle={props.showGrabHandle}
            isBottomSheet={props.isBottomSheet}
            isSideDrawer={props.isSideDrawer}
          />
        </div>
      </OnColorReset>
    </ContentEdgePaddingProvider>
  );
}

function SurfaceDialog(
  props: ResponsiveSurfaceProps & { edge: 'bottom' | 'side' | undefined }
): JSX.Element {
  const maxHeight = useModalContentMaxHeight(() => props.maxHeight);
  const closable = (): boolean => props.closable ?? true;
  const requestClose = (): void => {
    if (closable()) props.onClose();
  };
  return (
    <ModalRoot
      visible={props.visible}
      onRequestClose={requestClose}
      stackId={props.stackId}
      label={props.label}
      kind={props.kind}
      cues={props.cues}
    >
      <ModalBackdrop
        edge={props.edge}
        onClick={requestClose}
        dismissOnBackdrop={closable() && props.dismissOnBackdrop !== false}
        dataSet={{ component: 'ResponsiveSurface', ...props.dataSet }}
      >
        <ModalContent
          edge={props.edge}
          size={props.size ?? 'medium'}
          height={props.height}
          inset={props.inset}
          padded={false}
          maxHeight={props.maxHeight}
        >
          <SurfaceChrome
            surface={props}
            maxHeight={props.edge === 'side' ? props.maxHeight : maxHeight()}
            showGrabHandle={
              props.edge === 'bottom' &&
              closable() &&
              props.dismissOnBackdrop !== false
            }
            isBottomSheet={props.edge === 'bottom'}
            isSideDrawer={props.edge === 'side'}
          />
        </ModalContent>
      </ModalBackdrop>
    </ModalRoot>
  );
}

/** Opens substantial content in a drawer or bottom sheet. Use modal presentation for decisions. */
export function ResponsiveSurface(props: ResponsiveSurfaceProps): JSX.Element {
  const layoutMode = useLayoutMode();
  const scope = createPendingOperationScope();
  const confirmNavigation = useConfirmNavigation();
  const requestClose = (): void => {
    if (scope.blocked())
      confirmNavigation(props.onClose, scope.pendingOperations());
    else props.onClose();
  };
  const size = (): ModalSize =>
    layoutMode() === 'compact' && props.inset !== true
      ? 'fullWidth'
      : (props.size ?? 'medium');
  return (
    <PendingOperationScopeContext value={scope}>
      <SurfaceDialog
        edge={surfaceEdge(props.presentation, layoutMode())}
        {...props}
        size={size()}
        onClose={requestClose}
      />
    </PendingOperationScopeContext>
  );
}
