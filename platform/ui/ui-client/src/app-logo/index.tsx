import { ART_STYLE } from '@platform/ui-shared/artwork';
import type { ColorTokenName } from '@platform/ui-shared/colors-types';
import {
  type ComponentDataSet,
  dataAttrs,
} from '@platform/ui-shared/component-id';
import { resolveColor } from '@platform/ui-shared/resolve-color';
import { spacing } from '@platform/ui-shared/scale';
import { brandMarkSize } from '@platform/ui-shared/sizes';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { ProductMark } from '../illustration/brand';

export { BrandScene, GamesArt } from '../illustration/brand';
export {
  AutomationArt,
  HomeArt,
  NotificationsArt,
  ProfileArt,
  SearchArt,
} from '../illustration/navigation';

import { useThemeTokens } from '../theme-context/index';

type AppLogoSize = keyof typeof brandMarkSize;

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
  const size = () => brandMarkSize[props.size ?? 'md'];
  const fill = () =>
    resolveColor(props.color, tokens.colors) ?? tokens.colors.text;
  const fontSize = () => Math.round(size() * ART_STYLE.wordmarkRatio);
  return (
    <div
      class="box flex-row items-center"
      {...dataAttrs({ component: 'AppLogo', ...props.dataSet })}
      role="img"
      aria-label={props.name}
      style={{
        gap: `${Math.max(1, Math.round(size() / spacing[4])) * spacing[1]}px`,
      }}
    >
      <Show when={props.mark !== false}>
        <Show when={props.markSrc} fallback={<ProductMark size={size()} />}>
          {(src) => (
            <img
              src={src()}
              width={size()}
              height={size()}
              alt=""
              aria-hidden="true"
            />
          )}
        </Show>
      </Show>
      <Show when={props.wordmark !== false}>
        <span
          class="text textTitle"
          style={{
            color: fill(),
            'font-size': `${fontSize()}px`,
            'line-height': `${Math.round(fontSize() * ART_STYLE.wordmarkLeading)}px`,
          }}
        >
          {props.name}
        </span>
      </Show>
    </div>
  );
}
