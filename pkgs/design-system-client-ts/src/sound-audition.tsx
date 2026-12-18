import { useTimers } from '@pkgs/clock-client-ts/solid';
import { useOptionalAudioPlaybackPort } from '@pkgs/sounds-client-ts/solid';
import { createInMemoryAudioPlaybackPort } from '@pkgs/sounds-shared-ts/in-memory-audio-playback-port';
import type { SoundThemeId } from '@pkgs/sounds-shared-ts/sound-presets';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import { DesignSystemProvider } from './design-system-provider';

export type SoundAuditionControls = {
  readonly theme: () => SoundThemeId;
  readonly changeTheme: (theme: SoundThemeId) => void;
  readonly reducedMotion: () => boolean;
  readonly changeReducedMotion: (reduced: boolean) => void;
  readonly schedule: (fn: () => void, delayMs: number) => () => void;
  readonly isLiveBrowser: boolean;
};

/**
 * Interactive audio host for reviewing the semantic sound design system in
 * Storybook with live Web Audio playback, theme switching, and reduced-motion
 * verification.
 */
export function SoundAuditionHost(props: {
  children: (
    theme: () => SoundThemeId,
    change: (theme: SoundThemeId) => void,
    controls: SoundAuditionControls
  ) => JSX.Element;
}): JSX.Element {
  const inheritedAudio = useOptionalAudioPlaybackPort();
  const timers = useTimers();
  const [theme, setTheme] = createSignal<SoundThemeId>('dark');
  const [reducedMotion, setReducedMotion] = createSignal(false);
  const fallbackAudio =
    inheritedAudio === undefined
      ? createInMemoryAudioPlaybackPort()
      : undefined;
  const controls: SoundAuditionControls = {
    theme,
    changeTheme: setTheme,
    reducedMotion,
    changeReducedMotion: setReducedMotion,
    schedule: (fn, delayMs) => {
      const handle = timers.setTimeout(fn, delayMs);
      return () => timers.clearTimeout(handle);
    },
    isLiveBrowser: inheritedAudio !== undefined,
  };
  return (
    <DesignSystemProvider
      audio={inheritedAudio ?? fallbackAudio}
      colorScheme={theme()}
      reducedMotion={reducedMotion()}
      fixedLayout={{ width: 1080, height: 820 }}
    >
      {props.children(theme, setTheme, controls)}
    </DesignSystemProvider>
  );
}
