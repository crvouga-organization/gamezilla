import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import { iconSize } from '@platform/ui-shared/sizes';
import { type JSX, Portal } from '@solidjs/web';
import { dynamicComponent, Show, useContext } from 'solid-js';
import { Button } from '../button/index';
import type { IconComponent } from '../create-icon/index';
import { iconPixels } from '../create-icon/index';
import { IconButton } from '../icon-button/index';
import { InfoIcon, TriangleAlertIcon, XIcon } from '../icons';
import {
  DismissibleBannerPortalContext,
  type DismissibleBannerPosition,
} from '../overlay-portal/index';
import { useSwipeDismiss } from '../presence';
import { useUiCue } from '../theme-context/index';

export { DismissibleBannerPortalProvider } from '../overlay-portal/index';

type DismissibleBannerTone = 'paper' | 'warning' | 'info';

const MISSING_PORTAL_MSG =
  'Edge banners require DismissibleBannerPortalProvider at the app root. Wrap your app inside the theme root with <DismissibleBannerPortalProvider>…</DismissibleBannerPortalProvider>.';

export type EdgeBannerProps = {
  children: JSX.Element;
  /** Edge host to mount into. Default `top`. */
  position?: DismissibleBannerPosition | undefined;
  /** When false, nothing is rendered (missing portal is ignored). Default true. */
  visible?: boolean | undefined;
  /**
   * Paint the banner sheet around the children, as `DismissibleBanner` does:
   * the tone's fill over an opaque page colour, a hairline on the content
   * side and the safe area on the edge. Unset, the children paint themselves.
   */
  sheet?: DismissibleBannerTone | undefined;
  /** Rendered as `data-testid` on the sheet. */
  testId?: string | undefined;
  /**
   * Let taps through the banner chrome to the screen beneath, re-enabling
   * hits only on interactive controls. Use when the banner overlays content
   * that must stay tappable; the sheet still paints over the edge.
   */
  passThrough?: boolean | undefined;
};

function EdgeBannerSheet(props: EdgeBannerProps): JSX.Element {
  return (
    <Show when={props.sheet} fallback={props.children}>
      {(tone) => (
        <div class={OPAQUE_UNDER_TRANSLUCENT_WASH} data-testid={props.testId}>
          <div class={sheetClass(props.position ?? 'top', tone())}>
            {props.children}
          </div>
        </div>
      )}
    </Show>
  );
}

/** Portal arbitrary chrome into a banner host, over the edge of the app. */
export function EdgeBanner(props: EdgeBannerProps): JSX.Element {
  const portal = useContext(DismissibleBannerPortalContext);
  const position = (): DismissibleBannerPosition => props.position ?? 'top';
  const visible = (): boolean => props.visible ?? true;

  createSteadyEffect(
    () => portal === null && visible(),
    (unhosted) => {
      if (unhosted) throw new Error(MISSING_PORTAL_MSG);
    }
  );

  return (
    <Show when={portal?.host(position())}>
      {(host) => (
        <Portal mount={host()}>
          <Show when={visible()}>
            <div
              class={[
                'box w-full overflow-hidden shrink-0 shadow-float',
                props.passThrough === true
                  ? 'pointer-events-none'
                  : 'pointer-events-auto',
              ]}
            >
              <EdgeBannerSheet {...props} />
            </div>
          </Show>
        </Portal>
      )}
    </Show>
  );
}

export type DismissibleBannerProps = {
  visible: boolean;
  /** Called when the dismiss control is pressed (instant). */
  onDismiss: () => void;
  /** Primary prompt line. */
  title: JSX.Element;
  /** Optional secondary line under the title. */
  subtitle?: JSX.Element | undefined;
  /** Label for a single optional action control (requires {@link onActionClick}). */
  actionLabel?: JSX.Element | undefined;
  /** Handler for {@link actionLabel}. */
  onActionClick?: (() => void) | undefined;
  /** DOM `data-*` identifiers for the action control. */
  actionDataSet?: ComponentDataSet | undefined;
  /** Edge the banner attaches to; also controls safe-area padding. */
  position?: DismissibleBannerPosition | undefined;
  /**
   * Sheet tint. `paper` (default) is the quiet `surface` well; `warning` and
   * `info` are their status washes, with a leading glyph in the same hue.
   */
  tone?: DismissibleBannerTone | undefined;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
};

function DismissibleBannerPromptBody(props: {
  title: JSX.Element;
  subtitle: JSX.Element | undefined;
  actionLabel: JSX.Element | undefined;
  onActionClick: (() => void) | undefined;
  actionDataSet: ComponentDataSet | undefined;
}): JSX.Element {
  return (
    <div class="box flex-1 min-w-0 flex-row items-center gap-2 flex-wrap">
      <div class="box flex-1 min-w-56">
        <p class="text textLabel">{props.title}</p>
        <Show when={props.subtitle !== undefined && props.subtitle !== null}>
          <p class="text textCaption text-text-secondary">{props.subtitle}</p>
        </Show>
      </div>
      <Show
        when={
          props.actionLabel !== undefined &&
          props.actionLabel !== null &&
          props.onActionClick !== undefined
        }
      >
        <span class="pointer-events-auto">
          <Button
            size="sm"
            title={props.actionLabel}
            onClick={() => props.onActionClick?.()}
            dataSet={props.actionDataSet}
          />
        </span>
      </Show>
    </div>
  );
}

type BannerToneSpec = {
  readonly surface: string;
  readonly icon: IconComponent | undefined;
  readonly iconColor: string;
};

const TONE: Record<DismissibleBannerTone, BannerToneSpec> = {
  paper: { surface: 'bg-surface', icon: undefined, iconColor: 'icon' },
  warning: {
    surface: 'bg-warning-surface',
    icon: TriangleAlertIcon,
    iconColor: 'warning',
  },
  info: { surface: 'bg-info-surface', icon: InfoIcon, iconColor: 'info' },
};

const OPAQUE_UNDER_TRANSLUCENT_WASH = 'box w-full bg-background';

function sheetClass(
  position: DismissibleBannerPosition,
  tone: DismissibleBannerTone
): string {
  const edge =
    position === 'top'
      ? 'safeTop border-b border-solid border-border'
      : 'safeBottom border-t border-solid border-border';
  return `box w-full ${TONE[tone].surface} ${edge}`;
}

function BannerToneIcon(props: { tone: DismissibleBannerTone }): JSX.Element {
  const ToneIcon = dynamicComponent(() => TONE[props.tone].icon);
  return (
    <Show when={TONE[props.tone].icon}>
      <ToneIcon
        size={iconPixels(iconSize.md)}
        color={TONE[props.tone].iconColor}
      />
    </Show>
  );
}

function DismissibleBannerFrame(
  props: DismissibleBannerProps & {
    position: DismissibleBannerPosition;
    tone: DismissibleBannerTone;
    dismiss: () => void;
  }
): JSX.Element {
  const { t } = useLingui();
  return (
    <div class={OPAQUE_UNDER_TRANSLUCENT_WASH}>
      <div class={sheetClass(props.position, props.tone)}>
        <div class="box w-full max-w-ui-wide mx-auto flex-row items-center gap-3 py-3 pl-4 pr-2">
          <BannerToneIcon tone={props.tone} />
          <DismissibleBannerPromptBody
            title={props.title}
            subtitle={props.subtitle}
            actionLabel={props.actionLabel}
            onActionClick={props.onActionClick}
            actionDataSet={props.actionDataSet}
          />
          <span class="pointer-events-auto">
            <IconButton
              onClick={props.dismiss}
              cue="cancel"
              label={t`Dismiss`}
              aria-label={t`Dismiss`}
              tooltip="none"
              dataSet={{ component: 'DismissibleBannerDismiss' }}
            >
              <XIcon size="md" />
            </IconButton>
          </span>
        </div>
      </div>
    </div>
  );
}

/**
 * Show a dismissible status message in the shell's top or bottom banner host.
 * Mount DismissibleBannerPortalProvider once around the shell; use EdgeBanner
 * when the content needs custom chrome instead of the standard message sheet.
 * @summary Show a dismissible status message in shell chrome
 */
export function DismissibleBanner(props: DismissibleBannerProps): JSX.Element {
  const cue = useUiCue();
  const position = (): DismissibleBannerPosition => props.position ?? 'top';
  const tone = (): DismissibleBannerTone => props.tone ?? 'paper';
  const swipe = useSwipeDismiss({
    directions: () =>
      position() === 'top'
        ? ['up', 'left', 'right']
        : ['down', 'left', 'right'],
    enabled: () => props.visible,
    fadeElement: true,
    config: { fallbackSpanPx: 120, minDismissPx: 48 },
    onDismiss: () => {
      cue('cancel');
      props.onDismiss();
    },
  });

  return (
    <EdgeBanner position={position()} visible={props.visible} passThrough>
      <div
        ref={swipe.ref}
        class="box w-full pointer-events-none"
        role="status"
        style={swipe.style()}
        {...swipe.attrs()}
        {...dataAttrs({
          component: 'DismissibleBanner',
          position: position(),
          ...props.dataSet,
        })}
      >
        <DismissibleBannerFrame
          {...props}
          position={position()}
          tone={tone()}
          dismiss={() => props.onDismiss()}
        />
      </div>
    </EdgeBanner>
  );
}
