import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { TaskScope } from '@pkgs/ui-semantic-client-ts/semantic-page';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { AppUpdateRequiredBanner } from './app-update-required';
import { useAppHost } from './embedded-app-context';
import { usePerfHudPreference } from './perf-hud-preference';

const AppCommandPalette = deferredComponent(
  () => import('./app-commands'),
  'AppCommandPalette',
  { fallback: () => null }
);

const PerfHudOverlay = deferredComponent(
  () => import('./perf-hud-overlay'),
  'PerfHudOverlay',
  { fallback: () => null }
);

function DeferredPerfHudOverlay(): JSX.Element {
  const { enabled } = usePerfHudPreference();
  return (
    <Show when={enabled()}>
      <PerfHudOverlay />
    </Show>
  );
}

export function AppUiProvider(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const host = useAppHost();
  const engine = useSyncEngine();
  return (
    <>
      <AppUpdateRequiredBanner />
      <DeferredPerfHudOverlay />
      <TaskScope
        subject="application"
        ownsInput={host.manageShortcutScope}
        tasks={<AppCommandPalette />}
        onRefresh={() => engine.refreshQueries()}
      >
        {props.children}
      </TaskScope>
    </>
  );
}
