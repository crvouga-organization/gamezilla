import { useClientEnv } from '@libs/app-env-client-ts/client-env-context';
import { useLocalDbReady } from '@libs/app-env-client-ts/local-db-ready-context';
import { deferredModule } from '@libs/app-root-client-ts/cold-spaces-shell';
import { AfterReveal } from '@pkgs/ui-shell-client-ts/opening';
import type { JSX } from '@solidjs/web';
import { type Component, createSignal, Show } from 'solid-js';

type ReporterComponent = Component<{ readonly children: JSX.Element }>;
type LoadedReporter = { readonly component: ReporterComponent };

const LIVE_REPORTER_DELAY_MS = 60_000;

const LIVE_REPORTER = deferredModule(
  () => import('@libs/observatory-client-ts/live-session-reporter')
);

function currentReporter(): LoadedReporter | null {
  const loaded = LIVE_REPORTER.peek();
  return loaded === undefined
    ? null
    : { component: loaded.LiveSessionReporter };
}

export function prefetchLiveSessionReporter(): Promise<void> {
  return LIVE_REPORTER.load().then(() => undefined);
}

export function DeferredLiveSessionReporter(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const env = useClientEnv();
  const dbReady = useLocalDbReady();
  const [reporter, setReporter] = createSignal<LoadedReporter | null>(
    currentReporter()
  );
  const start = (): void => {
    void LIVE_REPORTER.load()
      .then((mod) => setReporter({ component: mod.LiveSessionReporter }))
      .catch(() => undefined);
  };
  return (
    <>
      <Show when={reporter() === null && dbReady()}>
        <AfterReveal
          timers={env.timers}
          delayMs={LIVE_REPORTER_DELAY_MS}
          immediateEvent="app:prefetch-now"
          onDue={start}
        />
      </Show>
      <Show when={reporter()} keyed>
        {(loaded) => <loaded.component>{null}</loaded.component>}
      </Show>
      {props.children}
    </>
  );
}
