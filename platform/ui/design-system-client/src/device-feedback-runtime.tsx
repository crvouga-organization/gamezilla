import {
  useClock,
  useOptionalVisibilityPort,
} from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useOptionalHaptics } from '@platform/device-client/solid';
import type { HapticsPort } from '@platform/device-shared/haptics';
import { useOptionalSoundEngine } from '@platform/sounds-client/contexts';
import { SoundEngineProvider } from '@platform/sounds-client/solid';
import type { SoundEngine } from '@platform/sounds-shared/sound-engine';
import {
  type UiCuePort,
  useOptionalColorScheme,
  useOptionalReducedMotion,
} from '@platform/ui-client/theme-context';
import type { JSX } from '@solidjs/web';
import { createSignal, onCleanup, Show, untrack } from 'solid-js';
import { createPolicedCuePort } from './ui-sound-theme';

export function useForegroundState(): () => boolean {
  const visibility = useOptionalVisibilityPort();
  const [foreground, setForeground] = createSignal(
    visibility?.isVisible() !== false
  );
  if (visibility !== undefined) {
    onCleanup(
      visibility.subscribe(() => setForeground(visibility.isVisible()))
    );
  }
  return foreground;
}

export function useDeviceCues(
  engine: () => SoundEngine | undefined,
  haptics: HapticsPort
): UiCuePort {
  const clock = useClock();
  const colorScheme = useOptionalColorScheme();
  return createPolicedCuePort(
    (sound, options, event) => {
      if (event !== undefined) engine()?.playEvent(event);
      else engine()?.play(sound, options);
    },
    clock,
    haptics,
    () => colorScheme && untrack(colorScheme)
  );
}

function CueBinder(props: {
  readonly onCuePort: (port: UiCuePort) => void;
  readonly onSoundEngine?: (engine: SoundEngine | undefined) => void;
}): JSX.Element {
  const attach = untrack(() => props.onSoundEngine);
  const engine = attach === undefined ? undefined : useOptionalSoundEngine();
  const port = useDeviceCues(() => engine?.(), useOptionalHaptics());
  if (attach !== undefined) {
    createSteadyEffect(() => engine?.(), attach);
    onCleanup(() => attach(undefined));
  }
  untrack(() => props.onCuePort)(port);
  return null;
}

/** Wire sound engine and haptic feedback ports for the device feedback runtime. */
export function DeviceFeedbackEngine(props: {
  readonly audioAvailable: boolean;
  readonly onCuePort: (port: UiCuePort) => void;
  readonly onSoundEngine: (engine: SoundEngine | undefined) => void;
}): JSX.Element {
  const clock = useClock();
  const reducedMotion = useOptionalReducedMotion();
  const colorScheme = useOptionalColorScheme();
  const foreground = useForegroundState();
  return (
    <Show
      when={props.audioAvailable}
      fallback={<CueBinder onCuePort={props.onCuePort} />}
    >
      <SoundEngineProvider
        reducedMotion={reducedMotion}
        theme={() => colorScheme?.()}
        foreground={foreground}
        now={() => clock.now()}
      >
        <CueBinder
          onCuePort={props.onCuePort}
          onSoundEngine={props.onSoundEngine}
        />
      </SoundEngineProvider>
    </Show>
  );
}
