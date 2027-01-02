import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import { swipeBackdropOpacity } from '@platform/ui-shared/escape-dismiss-stack';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import {
  ModalDismissContext,
  useModalEndingStyle,
} from '../modal-title-id/index';
import { useSwipeDismiss } from '../presence';
import { useUiCue } from '../theme-context/index';

const BOTTOM_SHEET_RUBBER_BAND_PX = 24;

export type ModalBackdropProps = {
  /** Fired on click outside the content (when `dismissOnBackdrop`). */
  onClick: () => void;
  /** When `false`, clicks on the scrim are ignored. Default `true`. */
  dismissOnBackdrop?: boolean | undefined;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
  edge?: 'side' | 'bottom' | undefined;
  children?: JSX.Element | undefined;
};

function BottomSheetSkirt(props: {
  readonly active: boolean;
  readonly swipe: ReturnType<typeof useSwipeDismiss>;
  readonly skirtRef: (el: HTMLDivElement | undefined) => void;
}): JSX.Element {
  return (
    <Show when={props.active}>
      <div
        ref={props.skirtRef}
        class="sheetOverscrollSkirt"
        aria-hidden="true"
        style={props.swipe.style()}
        {...props.swipe.attrs()}
      />
    </Show>
  );
}

function useModalBackdropSwipe(args: {
  readonly props: ModalBackdropProps;
  readonly dismissible: () => boolean;
  readonly getScrim: () => HTMLDivElement | undefined;
  readonly getSkirt: () => HTMLDivElement | undefined;
}) {
  const cue = useUiCue();
  return useSwipeDismiss({
    directions: () => (args.props.edge === 'side' ? ['right'] : ['down']),
    enabled: args.dismissible,
    config: {
      get rubberBandPx(): number | undefined {
        return args.props.edge === 'bottom'
          ? BOTTOM_SHEET_RUBBER_BAND_PX
          : undefined;
      },
    },
    onFrame: (progress, transform) => {
      const scrim = args.getScrim();
      if (scrim !== undefined) {
        scrim.style.opacity = String(swipeBackdropOpacity(progress));
      }
      const skirt = args.getSkirt();
      if (skirt !== undefined) {
        skirt.style.transform = transform;
      }
    },
    onProgress: (progress, settling, meta) => {
      const scrim = args.getScrim();
      if (scrim !== undefined) {
        if (meta?.dismissing === true) {
          scrim.style.opacity = String(swipeBackdropOpacity(progress));
        } else if (settling || progress === 0) {
          scrim.style.opacity = '';
        }
      }
      const skirt = args.getSkirt();
      if (skirt !== undefined && (settling || progress === 0)) {
        skirt.style.transform = '';
      }
    },
    onThresholdChange: (crossed) => {
      if (crossed) cue('pick');
    },
    onDismiss: () => args.props.onClick(),
  });
}

/**
 * `ModalBackdrop` -- semi-transparent scrim that dismisses on click outside.
 *
 * The centering layer is pointer-transparent
 * (`.boxNone`) so clicks beside the content reach the scrim; the scrim itself
 * is a non-focusable, `aria-hidden` layer -- keyboard users dismiss with
 * Escape through the surrounding {@link FocusTrap}.
 *
 * The scrim fades in over 200ms (`.scrimEnter`) and out over 150ms as the
 * modal closes; the content keeps the
 * 16px modal margin (`MODAL_CONTENT_MARGIN_STEP`, `p-4`) from every edge.
 *
 * Relies on a sized ancestor (the {@link ModalRoot} focus trap fills the
 * surface layer) so this fill expands to the viewport.
 */
export function ModalBackdrop(props: ModalBackdropProps): JSX.Element {
  let scrimEl: HTMLDivElement | undefined;
  let skirtEl: HTMLDivElement | undefined;
  const dismissible = (): boolean => props.dismissOnBackdrop ?? true;
  const endingStyle = useModalEndingStyle();
  const swipe = useModalBackdropSwipe({
    props,
    dismissible,
    getScrim: () => scrimEl,
    getSkirt: () => skirtEl,
  });
  const scrimStyle = (): JSX.CSSProperties =>
    swipe.dismissing()
      ? { opacity: String(swipeBackdropOpacity(swipe.progress())) }
      : {};
  return (
    <ModalDismissContext value={swipe}>
      <div
        ref={swipe.ref}
        class="box flex-1 w-full h-full"
        {...dataAttrs({ component: 'ModalBackdrop', ...props.dataSet })}
      >
        <div
          ref={(el) => {
            scrimEl = el;
          }}
          class="box scrimEnter absolute inset-0 bg-scrim"
          data-component="ModalScrim"
          data-ending-style={endingStyle()}
          aria-hidden="true"
          style={scrimStyle()}
          {...swipe.attrs()}
          onClick={() => {
            if (dismissible()) props.onClick();
          }}
        />
        <div
          data-modal-placement={
            props.edge === 'side' ? undefined : (props.edge ?? 'center')
          }
          class={[
            { 'box flex-1 w-full h-full items-end': props.edge === 'side' },
            { boxNone: true },
          ]}
        >
          {props.children}
          <BottomSheetSkirt
            active={
              props.edge === 'bottom' && (swipe.swiping() || swipe.settling())
            }
            swipe={swipe}
            skirtRef={(el) => {
              skirtEl = el;
            }}
          />
        </div>
      </div>
    </ModalDismissContext>
  );
}
