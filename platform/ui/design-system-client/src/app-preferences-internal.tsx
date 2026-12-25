import { foregroundInput } from '@platform/clock-client/display-refresh';
import {
  useOptionalVisibilityPort,
  type VisibilityPort,
} from '@platform/clock-client/solid';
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
  onCleanup(
    followForegroundInput(
      globalThis.document,
      untrack(useOptionalVisibilityPort)
    )
  );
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

export function followForegroundInput(
  page: Document | undefined,
  visibility?: VisibilityPort
) {
  const input = foregroundInput();
  if (!input || typeof page === 'undefined') return () => undefined;
  const work = input;
  const view = page.defaultView;
  if (!view) return () => undefined;
  const listeners = new AbortController();
  const options = { capture: true, passive: true, signal: listeners.signal };
  const pressed = new Map<number, () => void>();
  function reset() {
    for (const release of pressed.values()) release();
    pressed.clear();
  }
  function end(event: PointerEvent) {
    work.interact();
    pressed.get(event.pointerId)?.();
    pressed.delete(event.pointerId);
  }
  for (const event of ['keydown', 'input', 'wheel', 'scroll'])
    view.addEventListener(event, work.interact, options);
  view.addEventListener(
    'pointerdown',
    (event) => {
      end(event);
      pressed.set(event.pointerId, work.hold());
    },
    options
  );
  view.addEventListener('pointerup', end, options);
  view.addEventListener('pointercancel', end, options);
  view.addEventListener('blur', reset, { signal: listeners.signal });
  const stop = visibility?.subscribe(reset);
  return () => {
    stop?.();
    listeners.abort();
    reset();
  };
}
