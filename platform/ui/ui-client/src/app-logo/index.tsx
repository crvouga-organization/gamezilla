import {
  APP_ICON_SVG,
  appIcon,
  svgToDataUri,
} from '@platform/ui-shared/app-icon';
import type { ColorTokenName } from '@platform/ui-shared/colors-types';
import {
  type ComponentDataSet,
  componentDataAttrs,
  dataAttrs,
} from '@platform/ui-shared/component-id';
import { resolveColor } from '@platform/ui-shared/resolve-color';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import bellImage from '../../assets/illustrations/bell.webp?inline';
import magnifierImage from '../../assets/illustrations/magnifier.webp?inline';
import profileCardImage from '../../assets/illustrations/profile-card.webp?inline';
import robotImage from '../../assets/illustrations/robot.webp?inline';
import { type IconProps, iconEdge } from '../create-icon/index';
import { useThemeTokens } from '../theme-context/index';

const mark = svgToDataUri(APP_ICON_SVG);
const mascot = svgToDataUri(appIcon('foreground'));

type AppLogoSize = 'sm' | 'md' | 'lg' | 'xl';

const LOGO_PX: Readonly<Record<AppLogoSize, number>> = {
  sm: 20,
  md: 28,
  lg: 32,
  xl: 48,
};

export type AppLogoProps = {
  /** Product wordmark supplied by the host. */
  name: string;
  /** Host-configured artwork. Defaults to the shared app icon. */
  markSrc?: string | undefined;
  /** Semantic size of the mark (the wordmark scales proportionally). Defaults to `md`. */
  size?: AppLogoSize | undefined;
  /** Show the mark beside the wordmark. Defaults to true. */
  mark?: boolean | undefined;
  /** Show the wordmark alongside the mark. Defaults to true. */
  wordmark?: boolean | undefined;
  /** Semantic color token for the wordmark. Defaults to text. */
  color?: ColorTokenName | undefined;
  dataSet?: ComponentDataSet | undefined;
};

const WORDMARK_HEIGHT_RATIO = 0.68;

/**
 * `AppLogo` — host-supplied artwork and a product wordmark. The intrinsic
 * brand artwork is a scoped color exception; surrounding chrome stays neutral.
 * Mark-only instances retain the accessible product name; wordmark-only
 * instances (`mark={false}`) show the name alone. This is branding,
 * not a page heading.
 *
 * @example
 * ```tsx
 * <AppLogo name="acme" markSrc="/mark.svg" /> // configured mark + wordmark
 * <AppLogo name="acme" size="xl" />        // larger for splash / hero
 * ```
 */
export function AppLogo(props: AppLogoProps): JSX.Element {
  const tokens = useThemeTokens();
  const size = () => LOGO_PX[props.size ?? 'md'];
  const fill = () =>
    resolveColor(props.color, tokens.colors) ?? tokens.colors.text;
  const fontSize = () => Math.round(size() * WORDMARK_HEIGHT_RATIO);
  return (
    <div
      class="box flex-row items-center"
      {...dataAttrs({ component: 'AppLogo', ...props.dataSet })}
      role="img"
      aria-label={props.name}
      style={{ gap: `${Math.max(1, Math.round(size() / 16)) * 4}px` }}
    >
      <Show when={props.mark !== false}>
        <img
          src={props.markSrc ?? mark}
          width={size()}
          height={size()}
          alt=""
          aria-hidden="true"
        />
      </Show>
      <Show when={props.wordmark !== false}>
        <span
          class="text textTitle"
          style={{
            color: fill(),
            'font-size': `${fontSize()}px`,
            'line-height': `${Math.round(fontSize() * 1.1)}px`,
          }}
        >
          {props.name}
        </span>
      </Show>
    </div>
  );
}

function NavArt(
  props: Pick<IconProps, 'size' | 'dataSet'> & { readonly src: string }
): JSX.Element {
  return (
    <img
      {...componentDataAttrs('Illustration', props.dataSet)}
      src={props.src}
      decoding="sync"
      data-icon-family="artwork"
      alt=""
      aria-hidden="true"
      width={iconEdge(props.size ?? 'xl')}
      height={iconEdge(props.size ?? 'xl')}
      class="shrink-0"
    />
  );
}

/** The fixed brand mascot marks the spaces where players meet. */
export function GamesArt(
  props: Pick<IconProps, 'size' | 'dataSet'>
): JSX.Element {
  return <NavArt {...props} src={mascot} />;
}

function PlayingPiece(props: { x: number; color: string; shade: string }) {
  return (
    <g transform={`translate(${props.x} 94)`}>
      <ellipse rx="19" ry="7" fill="var(--ui-color-shadow-soft)" />
      <path fill={props.shade} d="M-16-8v5a16 6 0 0 0 32 0v-5z" />
      <path
        fill={props.color}
        d="M-6-26c0 11-10 12-10 18a16 6 0 0 0 32 0c0-6-10-7-10-18z"
      />
      <circle cy="-31" r="12" fill={props.shade} />
      <circle cy="-33" r="11" fill={props.color} />
      <circle
        cx="-4"
        cy="-37"
        r="3"
        fill="var(--ui-color-on-primary)"
        opacity=".75"
      />
    </g>
  );
}

/** The opening and loaded directories share one illustration and its reserved space. */
export function GameTableArt(
  props: Pick<IconProps, 'size' | 'dataSet'>
): JSX.Element {
  return (
    <>
      <svg data-game-table="" aria-hidden="true" viewBox="0 0 264 164">
        <path
          fill="var(--ui-color-primary-lip)"
          d="m12 90 120-54 120 54v8l-120 54L12 98z"
        />
        <g transform="matrix(30 13.5 -30 13.5 132 36)">
          <path fill="var(--ui-color-primary-face)" d="M0 0h4v4H0z" />
          <path
            fill="var(--ui-color-on-primary)"
            opacity=".68"
            d="M0 0h1v1H0zM2 0h1v1H2zM1 1h1v1H1zM3 1h1v1H3zM0 2h1v1H0zM2 2h1v1H2zM1 3h1v1H1zM3 3h1v1H3z"
          />
        </g>
        <path
          d="m12 90 120 54 120-54"
          stroke="var(--ui-color-highlight)"
          stroke-width="2"
          fill="none"
        />
        <g transform="translate(132 76)">
          <ellipse cy="12" rx="37" ry="10" fill="var(--ui-color-shadow-soft)" />
          <path
            d="M-30 0v8a30 10 0 0 0 60 0V0Z"
            fill="var(--ui-color-avatar-bottom)"
          />
          <path
            d="M-30 0v5a30 10 0 0 0 60 0V0Z"
            fill="var(--ui-color-path-orange)"
          />
          <ellipse rx="30" ry="10" fill="var(--ui-color-avatar-top)" />
          <ellipse rx="23" ry="6" fill="var(--ui-color-avatar-bottom)" />
        </g>
        <g fill="var(--ui-color-avatar-top)">
          <path d="M66 12q1 11 11 12-10 1-11 12-1-11-11-12 10-1 11-12M225 29q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9" />
          <circle cx="192" cy="19" r="3" />
        </g>
        <g fill="var(--ui-color-path-blue)">
          <circle cx="35" cy="55" r="3" />
          <path d="M204 9q1 7 7 8-6 1-7 8-1-7-7-8 6-1 7-8" />
        </g>
        <PlayingPiece
          x={70}
          color="var(--ui-color-path-red)"
          shade="var(--ui-color-coral-lip)"
        />
        <PlayingPiece
          x={194}
          color="var(--ui-color-path-green)"
          shade="var(--ui-color-mint-lip)"
        />
      </svg>
      <GamesArt {...props} />
    </>
  );
}

/** Decorative robot illustration for bot avatars and automation states. */
export function AutomationArt(
  props: Pick<IconProps, 'size' | 'dataSet'>
): JSX.Element {
  return <NavArt {...props} src={robotImage} />;
}

/** Decorative bell illustration for notifications navigation and alerts. */
export function NotificationsArt(
  props: Pick<IconProps, 'size' | 'dataSet'>
): JSX.Element {
  return <NavArt {...props} src={bellImage} />;
}

/** Decorative identity-card illustration for profile navigation. */
export function ProfileArt(
  props: Pick<IconProps, 'size' | 'dataSet'>
): JSX.Element {
  return <NavArt {...props} src={profileCardImage} />;
}

/** Decorative magnifier illustration for search navigation and prompts. */
export function SearchArt(
  props: Pick<IconProps, 'size' | 'dataSet'>
): JSX.Element {
  return <NavArt {...props} src={magnifierImage} />;
}
