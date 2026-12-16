import type { SoundThemeId } from '@pkgs/sounds-shared-ts/sound-presets';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import { DesignSystemProvider } from './design-system-provider';

/** Preview interface and game sounds across themes and inspect why each feedback event plays or stays silent. */
export function SoundAuditionHost(props: {
  children: (
    theme: () => SoundThemeId,
    change: (theme: SoundThemeId) => void
  ) => JSX.Element;
}): JSX.Element {
  const [theme, setTheme] = createSignal<SoundThemeId>('dark');
  return (
    <DesignSystemProvider
      colorScheme={theme()}
      fixedLayout={{ width: 960, height: 720 }}
    >
      {props.children(theme, setTheme)}
    </DesignSystemProvider>
  );
}
