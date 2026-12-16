import type { MotionPreferencePort } from '@pkgs/device-shared-ts/motion-preference';
import { KvProvider } from '@pkgs/kv-root-client-ts/solid';
import { useTestViewport } from '@pkgs/ui-root-client-ts/test-viewport';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import type { JSX } from '@solidjs/web';
import { createSignal, onCleanup, untrack } from 'solid-js';

/** Provide persisted preferences and the motion setting for the lifetime of an application or preview. */
export function AppPreferences(props: {
  readonly kv: Parameters<typeof KvProvider>[0]['value'];
  readonly motion: MotionPreferencePort;
  readonly location?: 'application' | 'embedded' | undefined;
  readonly viewport?:
    | { readonly width: number; readonly height: number }
    | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  const kv = untrack(() => props.kv);
  const viewport = untrack(() => props.viewport) ?? useTestViewport();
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
import {
  DesignSystemProvider,
  type DesignSystemProviderProps,
} from './design-system-provider';

/** Connect sound and haptic feedback to device capabilities once opening has finished. */
export function DeviceFeedback(
  props: Pick<DesignSystemProviderProps, 'audio' | 'haptics'> & {
    readonly opening: () => boolean;
    readonly children: JSX.Element;
  }
): JSX.Element {
  return (
    <DesignSystemProvider
      audio={props.audio}
      haptics={props.haptics}
      manageDocumentTheme={false}
      transparent
    >
      <SpinnerProvider quietActivity={props.opening}>
        {props.children}
      </SpinnerProvider>
    </DesignSystemProvider>
  );
}

import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { usePendingNavigation } from '@pkgs/ui-root-client-ts/pending-navigation';
import { createEffect, Show } from 'solid-js';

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
