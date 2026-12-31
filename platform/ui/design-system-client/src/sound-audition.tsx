import { useOptionalAudioPlaybackPort } from '@platform/sounds-client/contexts';
import type { SoundThemeId } from '@platform/sounds-shared/sound-presets';
import { SurfaceStackProvider } from '@platform/ui-client/surface-stack';
import { ToastProvider } from '@platform/ui-client/toaster';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import { DesignSystemProvider } from './design-system-provider';

export type SoundAuditionHostControls = {
  readonly theme: () => SoundThemeId;
  readonly setTheme: (theme: SoundThemeId) => void;
  readonly reducedMotion: () => boolean;
  readonly setReducedMotion: (reduced: boolean) => void;
};

/** Preview the semantic sound design system with live browser audio, theme switching, and reduced-motion simulation. */
export function SoundAuditionHost(props: {
  children: (controls: SoundAuditionHostControls) => JSX.Element;
}): JSX.Element {
  const inheritedAudio = useOptionalAudioPlaybackPort();
  const [theme, setTheme] = createSignal<SoundThemeId>('dark');
  const [reducedMotion, setReducedMotion] = createSignal(false);
  const controls: SoundAuditionHostControls = {
    theme,
    setTheme,
    reducedMotion,
    setReducedMotion,
  };
  return (
    <DesignSystemProvider
      audio={inheritedAudio}
      colorScheme={theme()}
      reducedMotion={reducedMotion()}
      fixedLayout={{ width: 1080, height: 820 }}
    >
      <SurfaceStackProvider>
        <ToastProvider>
          <main class="box flex-1 w-full min-w-0 p-4 gap-4 bg-background text-text overflow-y-auto">
            {props.children(controls)}
          </main>
        </ToastProvider>
      </SurfaceStackProvider>
    </DesignSystemProvider>
  );
}
