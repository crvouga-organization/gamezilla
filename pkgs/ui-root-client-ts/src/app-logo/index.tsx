import { APP_ICON_SVG, svgToDataUri } from '@pkgs/ui-root-shared-ts/app-icon';
import type { ColorTokenName } from '@pkgs/ui-root-shared-ts/colors-types';
import {
  type ComponentDataSet,
  componentDataAttrs,
  dataAttrs,
} from '@pkgs/ui-root-shared-ts/component-id';
import { resolveColor } from '@pkgs/ui-root-shared-ts/resolve-color';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import bellImage from '../../assets/fluent-emoji/bell.webp?inline';
import identificationCardImage from '../../assets/fluent-emoji/identification-card.webp?inline';
import magnifyingGlassTiltedLeftImage from '../../assets/fluent-emoji/magnifying-glass-tilted-left.webp?inline';
import robotImage from '../../assets/fluent-emoji/robot.webp?inline';
import videoGameImage from '../../assets/fluent-emoji/video-game.webp?inline';
import { type IconProps, iconEdge } from '../create-icon/index';
import { useThemeTokens } from '../theme-context/index';

const mark = svgToDataUri(APP_ICON_SVG);

export type AppLogoSize = 'sm' | 'md' | 'lg' | 'xl';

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

const WORDMARK_HEIGHT_RATIO = 0.7;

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

/** Decorative controller illustration for games and spaces navigation. */
export function GamesArt(
  props: Pick<IconProps, 'size' | 'dataSet'>
): JSX.Element {
  return <NavArt {...props} src={videoGameImage} />;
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
  return <NavArt {...props} src={identificationCardImage} />;
}

/** Decorative magnifier illustration for search navigation and prompts. */
export function SearchArt(
  props: Pick<IconProps, 'size' | 'dataSet'>
): JSX.Element {
  return <NavArt {...props} src={magnifyingGlassTiltedLeftImage} />;
}
