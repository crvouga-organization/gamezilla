import type { MotionPreferencePort } from '@platform/device-shared/motion-preference';
import { KvProvider } from '@platform/kv-client/solid';
import { useTestViewport } from '@platform/ui-client/test-viewport';
import { ThemeProvider } from '@platform/ui-client/theme-context';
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
