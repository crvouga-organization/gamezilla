import {
  useClock,
  useOptionalVisibilityPort,
} from '@pkgs/clock-client-ts/solid';
import { useOptionalHaptics } from '@pkgs/device-client-ts/solid';
import {
  createGatedHaptics,
  type HapticsPort,
} from '@pkgs/device-shared-ts/haptics';
import {
  SoundEngineProvider,
  useOptionalSoundEngine,
} from '@pkgs/sounds-client-ts/solid';
import type { SoundEngine } from '@pkgs/sounds-shared-ts/sound-engine';
import {
  type UiCuePort,
  useOptionalColorScheme,
  useOptionalReducedMotion,
} from '@pkgs/ui-root-client-ts/theme-context';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal, onCleanup, Show, untrack } from 'solid-js';
import { useOptionalHapticsPreference } from './haptics-preference';
import { createPolicedCuePort } from './ui-sound-theme';

function useForegroundState(): () => boolean {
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

function CueBinder(props: {
  readonly haptics?: HapticsPort | undefined;
  readonly onCuePort: (port: UiCuePort) => void;
  readonly onSoundEngine: (engine: SoundEngine | undefined) => void;
}): JSX.Element {
  const engine = useOptionalSoundEngine();
  const clock = useClock();
  const colorScheme = useOptionalColorScheme();
  const inheritedHaptics = useOptionalHaptics();
  const reducedMotion = useOptionalReducedMotion();
  const hapticsPref = useOptionalHapticsPreference();
  const guardedHaptics = createGatedHaptics(
    () => props.haptics ?? inheritedHaptics,
    () => reducedMotion?.() !== true && hapticsPref?.enabled() !== false
  );
  const port = createPolicedCuePort(
    (sound, options, event) => {
      if (event !== undefined) engine?.().playEvent(event);
      else engine?.().play(sound, options);
    },
    clock,
    guardedHaptics,
    () => colorScheme?.()
  );
  createEffect(
    () => engine?.(),
    (current) => props.onSoundEngine(current)
  );
  untrack(() => props.onCuePort)(port);
  onCleanup(() => {
    props.onSoundEngine(undefined);
  });
  return null;
}

/** Wire sound engine and haptic feedback ports for the device feedback runtime. */
export function DeviceFeedbackEngine(props: {
  readonly audioAvailable: boolean;
  readonly haptics?: HapticsPort | undefined;
  readonly onCuePort: (port: UiCuePort) => void;
  readonly onSoundEngine: (engine: SoundEngine | undefined) => void;
}): JSX.Element {
  const clock = useClock();
  const reducedMotion = useOptionalReducedMotion();
  const colorScheme = useOptionalColorScheme();
  const foreground = useForegroundState();
  const haptics = untrack(() => props.haptics);
  return (
    <Show
      when={props.audioAvailable}
      fallback={
        <CueBinder
          haptics={haptics}
          onCuePort={props.onCuePort}
          onSoundEngine={props.onSoundEngine}
        />
      }
    >
      <SoundEngineProvider
        reducedMotion={reducedMotion}
        theme={() => colorScheme?.()}
        foreground={foreground}
        now={() => clock.now()}
      >
        <CueBinder
          haptics={haptics}
          onCuePort={props.onCuePort}
          onSoundEngine={props.onSoundEngine}
        />
      </SoundEngineProvider>
    </Show>
  );
}
