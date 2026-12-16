import {
  HapticsProvider,
  useOptionalHaptics,
} from '@pkgs/device-client-ts/solid';
import {
  createGatedHaptics,
  type HapticsPort,
} from '@pkgs/device-shared-ts/haptics';
import type { MotionPreferencePort } from '@pkgs/device-shared-ts/motion-preference';
import { KvProvider } from '@pkgs/kv-root-client-ts/solid';
import {
  AudioPlaybackProvider,
  SoundEngineContext,
  SoundsPreferenceProvider,
  useOptionalAudioPlaybackPort,
  useOptionalSoundsPreference,
} from '@pkgs/sounds-client-ts/contexts';
import type { FeedbackDecision } from '@pkgs/sounds-shared-ts/feedback-decision';
import type { AudioPlaybackPort } from '@pkgs/sounds-shared-ts/ports';
import type { SoundEngine } from '@pkgs/sounds-shared-ts/sound-engine';
import { useTestViewport } from '@pkgs/ui-root-client-ts/test-viewport';
import {
  ThemeProvider,
  type UiCuePort,
  UiCueProvider,
  useOptionalColorScheme,
  useOptionalReducedMotion,
} from '@pkgs/ui-root-client-ts/theme-context';
import type { JSX } from '@solidjs/web';
import {
  createEffect,
  createSignal,
  onCleanup,
  Show,
  untrack,
} from 'solid-js';
import {
  HapticsPreferenceProvider,
  useOptionalHapticsPreference,
} from './haptics-preference';

/** Provide persisted preferences and the motion setting for the lifetime of an application or preview. */
export function AppPreferences(props: {
  readonly kv: Parameters<typeof KvProvider>[0]['value'];
  readonly motion: MotionPreferencePort;
  readonly location?: 'application' | 'embedded' | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  const kv = untrack(() => props.kv);
  const viewport = useTestViewport();
  const motion = untrack(() => props.motion);
  const ownsDocument = untrack(() => props.location !== 'embedded');
  const [reduced, setReduced] = createSignal(motion.reduced());
  onCleanup(motion.subscribe(setReduced));
  return (
    <KvProvider value={kv}>
      <ThemeProvider
        reducedMotion={reduced()}
        manageDocumentTheme={ownsDocument}
        {...(viewport ? { fixedLayout: viewport } : {})}
      >
        {props.children}
      </ThemeProvider>
    </KvProvider>
  );
}

import { SpinnerProvider } from '@pkgs/ui-root-client-ts/spinner-context';

const EMPTY_DECISION: FeedbackDecision = {
  nextState: {
    rngState: 0x9e3779b9,
    seenActionIds: [],
    lastVariantBySound: {},
    lastPlayedAtBySound: {},
    lastCollisionAtByKey: {},
    activeVoices: [],
  },
  commands: [],
  outcome: 'skip',
  reason: 'audio-unavailable',
};

function createLazySoundEngineProxy(): {
  readonly engine: SoundEngine;
  readonly attach: (real: SoundEngine | undefined) => void;
} {
  let active: SoundEngine | undefined;
  let pendingSpeechActive: boolean | undefined;
  let pendingForeground: boolean | undefined;
  const attach = (real: SoundEngine | undefined): void => {
    active = real;
    if (real === undefined) return;
    if (pendingForeground !== undefined) {
      real.setForeground(pendingForeground);
    }
    if (pendingSpeechActive !== undefined) {
      real.setSpeechActive(pendingSpeechActive);
    }
  };
  const engine: SoundEngine = {
    play: (id, options) => active?.play(id, options),
    playEvent: (event, options) =>
      active?.playEvent(event, options) ?? EMPTY_DECISION,
    dispatch: (occurrence) => active?.dispatch(occurrence) ?? EMPTY_DECISION,
    startMusic: (id, options) =>
      active?.startMusic(id, options) ?? (() => undefined),
    startAmbience: (event, options) =>
      active?.startAmbience(event, options) ?? (() => undefined),
    syncMusic: () => active?.syncMusic(),
    setSpeechActive: (speaking) => {
      pendingSpeechActive = speaking;
      active?.setSpeechActive(speaking);
    },
    setForeground: (foreground) => {
      pendingForeground = foreground;
      active?.setForeground(foreground);
    },
    warm: (ids) => active?.warm(ids),
    dispose: () => active?.dispose(),
  };
  return { engine, attach };
}

type FeedbackEngineComponent =
  typeof import('./device-feedback-runtime').DeviceFeedbackEngine;

function useInteractionOrOpeningDone(opening: () => boolean): () => boolean {
  const [ready, setReady] = createSignal(!opening());
  createEffect(opening, (isOpening) => {
    if (!isOpening) setReady(true);
  });
  if (!ready() && typeof window !== 'undefined') {
    const controller = new AbortController();
    const wake = (): void => {
      controller.abort();
      setReady(true);
    };
    const opts = { capture: true, passive: true, signal: controller.signal };
    window.addEventListener('pointerdown', wake, opts);
    window.addEventListener('click', wake, opts);
    window.addEventListener('keydown', wake, opts);
    onCleanup(() => controller.abort());
  }
  return ready;
}

function DeferredEngineMount(props: {
  readonly audioAvailable: boolean;
  readonly haptics?: HapticsPort | undefined;
  readonly active: () => boolean;
  readonly onCuePort: (port: UiCuePort) => void;
  readonly onSoundEngine: (engine: SoundEngine | undefined) => void;
}): JSX.Element {
  const [Engine, setEngine] = createSignal<FeedbackEngineComponent | null>(
    null
  );
  let loading = false;
  createEffect(props.active, (enabled) => {
    if (!enabled || loading) return;
    loading = true;
    void import('./device-feedback-runtime')
      .then((mod) => {
        setEngine(() => mod.DeviceFeedbackEngine);
      })
      .catch(() => {
        loading = false;
      });
  });
  return (
    <Show when={Engine()} keyed>
      {(Component) => (
        <Component
          audioAvailable={props.audioAvailable}
          haptics={props.haptics}
          onCuePort={props.onCuePort}
          onSoundEngine={props.onSoundEngine}
        />
      )}
    </Show>
  );
}

function OptionalSoundsPrefs(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const existing = useOptionalSoundsPreference();
  return (
    <Show when={existing === undefined} fallback={props.children}>
      <SoundsPreferenceProvider>{props.children}</SoundsPreferenceProvider>
    </Show>
  );
}

function OptionalHapticsPrefs(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const existing = useOptionalHapticsPreference();
  return (
    <Show when={existing === undefined} fallback={props.children}>
      <HapticsPreferenceProvider>{props.children}</HapticsPreferenceProvider>
    </Show>
  );
}

function OptionalAudioProvider(props: {
  readonly audio?: AudioPlaybackPort | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <Show when={props.audio} keyed fallback={props.children}>
      {(audio) => (
        <AudioPlaybackProvider value={audio}>
          {props.children}
        </AudioPlaybackProvider>
      )}
    </Show>
  );
}

function FeedbackSurface(props: {
  readonly audio?: AudioPlaybackPort | undefined;
  readonly haptics?: HapticsPort | undefined;
  readonly opening: () => boolean;
  readonly children: JSX.Element;
}): JSX.Element {
  const inheritedAudio = useOptionalAudioPlaybackPort();
  const inheritedHaptics = useOptionalHaptics();
  const reducedMotion = useOptionalReducedMotion();
  const hapticsPref = useOptionalHapticsPreference();
  const audioAvailable = () =>
    props.audio !== undefined || inheritedAudio !== undefined;
  const active = useInteractionOrOpeningDone(props.opening);
  const proxy = createLazySoundEngineProxy();
  let currentCuePort: UiCuePort | undefined;
  const guardedHaptics = createGatedHaptics(
    () => props.haptics ?? inheritedHaptics,
    () => reducedMotion?.() !== true && hapticsPref?.enabled() !== false
  );
  const cuePort: UiCuePort = (cue) => currentCuePort?.(cue);
  return (
    <HapticsProvider value={guardedHaptics}>
      <SoundEngineContext.Provider value={() => proxy.engine}>
        <UiCueProvider value={cuePort}>
          <SpinnerProvider quietActivity={props.opening}>
            <DeferredEngineMount
              audioAvailable={audioAvailable()}
              haptics={props.haptics}
              active={active}
              onCuePort={(next) => {
                currentCuePort = next;
              }}
              onSoundEngine={proxy.attach}
            />
            {props.children}
          </SpinnerProvider>
        </UiCueProvider>
      </SoundEngineContext.Provider>
    </HapticsProvider>
  );
}

/** Connect sound and haptic feedback to device capabilities once opening has finished. */
export function DeviceFeedback(props: {
  readonly audio?: AudioPlaybackPort | undefined;
  readonly haptics?: HapticsPort | undefined;
  readonly opening: () => boolean;
  readonly children: JSX.Element;
}): JSX.Element {
  const existingColorScheme = useOptionalColorScheme();
  const inner = (): JSX.Element => (
    <OptionalAudioProvider audio={props.audio}>
      <OptionalHapticsPrefs>
        <OptionalSoundsPrefs>
          <FeedbackSurface
            audio={props.audio}
            haptics={props.haptics}
            opening={props.opening}
          >
            {props.children}
          </FeedbackSurface>
        </OptionalSoundsPrefs>
      </OptionalHapticsPrefs>
    </OptionalAudioProvider>
  );
  return (
    <Show
      when={existingColorScheme !== undefined}
      fallback={
        <ThemeProvider manageDocumentTheme={false} transparent>
          {inner()}
        </ThemeProvider>
      }
    >
      {inner()}
    </Show>
  );
}

import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { usePendingNavigation } from '@pkgs/ui-root-client-ts/pending-navigation';

const DeferredPendingNavigationConfirmation = deferredComponent(
  () => import('@pkgs/ui-root-client-ts/pending-navigation-provider'),
  'PendingNavigationConfirmation',
  { fallback: () => null }
);

function PendingNavigationConfirmationGate(): JSX.Element {
  const navigation = usePendingNavigation();
  createEffect(
    () => navigation?.blocked() === true,
    (blocked) => {
      if (blocked) void DeferredPendingNavigationConfirmation.preload();
    }
  );
  return (
    <Show when={navigation?.confirming()}>
      <DeferredPendingNavigationConfirmation />
    </Show>
  );
}

import { InteractionHost } from '@pkgs/ui-semantic-client-ts/semantic-page';
/** Scope navigation to the document history or an independent local session. */
export function ActiveJourney(props: {
  history: 'document' | 'local';
  children: JSX.Element;
}): JSX.Element {
  return (
    <InteractionHost
      scope={props.history === 'document' ? 'application' : 'embedded'}
    >
      {props.children}
      <PendingNavigationConfirmationGate />
    </InteractionHost>
  );
}
