import {
  deferredComponent,
  deferredModule,
} from '@platform/async-client/deferred-component';
import { HapticsProvider } from '@platform/device-client/solid';
import type { HapticsPort } from '@platform/device-shared/haptics';
import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  AudioPlaybackProvider,
  SoundEngineContext,
  useOptionalAudioPlaybackPort,
} from '@platform/sounds-client/contexts';
import type { FeedbackDecision } from '@platform/sounds-shared/feedback-decision';
import type { AudioPlaybackPort } from '@platform/sounds-shared/ports';
import type { SoundEngine } from '@platform/sounds-shared/sound-engine';
import { usePendingNavigation } from '@platform/ui-client/pending-navigation';
import { SpinnerProvider } from '@platform/ui-client/spinner-context';
import {
  ThemeProvider,
  type UiCuePort,
  UiCueProvider,
  useOptionalColorScheme,
} from '@platform/ui-client/theme-context';
import { InteractionHost } from '@platform/ui-semantic-client/semantic-page';
import { Alert, Alerts } from '@platform/ui-semantic-client/semantic-state';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal, onCleanup, Show, untrack } from 'solid-js';
import {
  HapticsPreferenceProvider,
  useGuardedHaptics,
  useOptionalHapticsPreference,
} from './haptics-preference';
import { SoundPreferenceLayer } from './private-sounds';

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
    syncEffects: () => active?.syncEffects(),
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

const DEVICE_FEEDBACK_RUNTIME = deferredModule(
  () => import('./device-feedback-runtime')
);

function useInteractionOrOpeningDone(opening: () => boolean): () => boolean {
  const initial = !untrack(opening);
  const [ready, setReady] = createSignal(initial);
  createEffect(opening, (isOpening) => {
    if (!isOpening) setReady(true);
  });
  if (!initial && typeof window !== 'undefined') {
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
  readonly active: () => boolean;
  readonly onCuePort: (port: UiCuePort) => void;
  readonly onSoundEngine: (engine: SoundEngine | undefined) => void;
}): JSX.Element {
  const [Engine, setEngine] = createSignal<FeedbackEngineComponent | null>(
    null
  );
  let loading = false;
  createEffect(
    () => props.active(),
    (enabled) => {
      if (!enabled || loading) return;
      loading = true;
      void DEVICE_FEEDBACK_RUNTIME.load()
        .then((mod) => {
          setEngine(() => mod.DeviceFeedbackEngine);
        })
        .catch(() => {
          loading = false;
        });
    }
  );
  return (
    <Show when={Engine()} keyed>
      {(Component) => (
        <Component
          audioAvailable={props.audioAvailable}
          onCuePort={props.onCuePort}
          onSoundEngine={props.onSoundEngine}
        />
      )}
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
  const guardedHaptics = useGuardedHaptics(() => props.haptics);
  const audioAvailable = () =>
    props.audio !== undefined || inheritedAudio !== undefined;
  const active = useInteractionOrOpeningDone(() => props.opening());
  const proxy = createLazySoundEngineProxy();
  let currentCuePort: UiCuePort | undefined;
  const cuePort: UiCuePort = (cue) => currentCuePort?.(cue);
  return (
    <HapticsProvider value={guardedHaptics}>
      <SoundEngineContext.Provider value={() => proxy.engine}>
        <UiCueProvider value={cuePort}>
          <SpinnerProvider quietActivity={props.opening}>
            <DeferredEngineMount
              audioAvailable={audioAvailable()}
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
        <SoundPreferenceLayer>
          <FeedbackSurface
            audio={props.audio}
            haptics={props.haptics}
            opening={props.opening}
          >
            {props.children}
          </FeedbackSurface>
        </SoundPreferenceLayer>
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

function UnaskedLeaveQuestion(props: {
  readonly onRetry: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const navigation = usePendingNavigation();
  return (
    <Alerts scope="page" lifetime="event">
      <Alert
        cause="offline"
        action={{ label: t`Try again`, run: () => props.onRetry() }}
        onDismiss={() => navigation?.stay()}
      >
        {t`An upload or change is still in progress. You can leave when it is done.`}
      </Alert>
    </Alerts>
  );
}

const DeferredPendingNavigationConfirmation = deferredComponent(
  () => import('@platform/ui-client/pending-navigation-provider'),
  'PendingNavigationConfirmation',
  {
    fallback: () => null,
    whenMissing: (props) => <UnaskedLeaveQuestion onRetry={props.onRetry} />,
  }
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
