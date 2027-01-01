import { createArrival } from '@platform/async-client/live-read';
import { useClientEnv } from '@product/app-env-client/client-env-context';
import { useLocalDbReady } from '@product/app-env-client/local-db-ready-context';
import { AfterFirstScreenIdle } from '@product/app-root-client/after-first-screen-idle';
import { deferredModule } from '@product/app-root-client/cold-spaces-shell';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';

const LIVE_REPORTER = deferredModule(
  () => import('@product/observatory-client/live-session-reporter')
);

export function prefetchLiveSessionReporter(): Promise<void> {
  return LIVE_REPORTER.load().then(() => undefined);
}

export function DeferredLiveSessionReporter(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const env = useClientEnv();
  const dbReady = useLocalDbReady();
  const [due, setDue] = createSignal(false);
  const reporter = createArrival(LIVE_REPORTER, { wanted: due });
  return (
    <>
      <Show when={!due() && reporter() === undefined && dbReady()}>
        <AfterFirstScreenIdle
          timers={env.timers}
          onDue={() => void setDue(true)}
        />
      </Show>
      <Show when={reporter()} keyed>
        {(loaded) => (
          <loaded.LiveSessionReporter>{null}</loaded.LiveSessionReporter>
        )}
      </Show>
      {props.children}
    </>
  );
}
