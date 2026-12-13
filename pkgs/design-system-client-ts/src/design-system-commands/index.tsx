import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { MonitorIcon, MoonIcon, SunIcon } from '@pkgs/ui-root-client-ts/icons';
import { useRegisterCommands } from '@pkgs/ui-root-client-ts/register-command';
import { useThemePreference } from '@pkgs/ui-root-client-ts/theme-context';
import type { Option } from '@pkgs/ui-semantic-client-ts/semantic-collection';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo } from 'solid-js';
import { useSoundsControlState } from '../private-sounds';

function useThemeMenuAction(): Accessor<Option> {
  const { t } = useLingui();
  const { colorScheme, setPreference } = useThemePreference();
  return createMemo(() => {
    const isLight = colorScheme() === 'light';
    return {
      task: isLight ? 'dark' : 'light',
      label: isLight ? t`Switch to dark mode` : t`Switch to light mode`,
      run: () => setPreference(isLight ? 'dark' : 'light'),
      dataSet: { testid: 'global-menu-theme' },
    };
  });
}

function ThemeCommands(): JSX.Element {
  const { t } = useLingui();
  const { preference, setPreference } = useThemePreference();
  useRegisterCommands(() => [
    {
      id: 'theme-light',
      title: t`Use light mode`,
      category: t`Preferences`,
      icon: SunIcon,
      keywords: [t`theme`, t`appearance`, t`light`, t`bright`, t`day`],
      visible: preference() !== 'light',
      run: () => setPreference('light'),
    },
    {
      id: 'theme-dark',
      title: t`Use dark mode`,
      category: t`Preferences`,
      icon: MoonIcon,
      keywords: [t`theme`, t`appearance`, t`dark`, t`night`],
      visible: preference() !== 'dark',
      run: () => setPreference('dark'),
    },
    {
      id: 'theme-system',
      title: t`Match system appearance`,
      category: t`Preferences`,
      icon: MonitorIcon,
      keywords: [t`theme`, t`appearance`, t`system`, t`auto`],
      visible: preference() !== 'system',
      run: () => setPreference('system'),
    },
  ]);
  return null;
}

function useSoundMenuAction(): Accessor<Option> {
  const { t } = useLingui();
  const prefs = useSoundsControlState();
  return createMemo(() => {
    const muted = prefs.muted();
    return {
      task: muted ? 'unmute' : 'mute',
      label: muted ? t`Unmute sound effects` : t`Mute sound effects`,
      run: () => prefs.setMuted(!muted),
      dataSet: { testid: 'global-menu-sound' },
    };
  });
}

function SoundCommands(): JSX.Element {
  const { t } = useLingui();
  const prefs = useSoundsControlState();
  useRegisterCommands(() => [
    {
      id: 'toggle-sound-effects',
      title: prefs.muted() ? t`Unmute sound effects` : t`Mute sound effects`,
      category: t`Preferences`,
      run: () => {
        prefs.setMuted(!prefs.muted());
      },
    },
  ]);
  return null;
}

/**
 * Registers theme and sound preference commands with the command palette.
 */
export function DeviceTasks(): JSX.Element {
  return (
    <>
      <ThemeCommands />
      <SoundCommands />
    </>
  );
}

export function usePreferenceTasks(): Accessor<readonly Option[]> {
  const appearance = useThemeMenuAction();
  const sounds = useSoundMenuAction();
  return () => [appearance(), sounds()];
}
