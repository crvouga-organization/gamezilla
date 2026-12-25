import { afterEach, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  createExperienceRecorder,
  installExperience,
} from '@platform/observability-shared/experience-metrics';
import {
  Observation,
  SampleAction,
} from '@platform/ui-evidence-client/testing';
import { ClientEnvProvider } from '@product/app-env-client/client-env-context';
import type { AppSyncEnginePool } from '@product/app-env-client/sync-engine-pool';
import { ScreenExperience } from '@product/app-root-client/screen-experience';
import {
  createRouter,
  memoryHistory,
  useIsRouting,
  useNavigate,
} from '@solidjs/router';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { flush, Loading } from 'solid-js';
import { clientEnvDouble } from './client-env-double';

const releases: (() => void)[] = [];

afterEach(() => {
  for (const release of releases.splice(0)) release();
  cleanup();
});

const unusedPool: AppSyncEnginePool = {
  getOrCreate: () => Promise.reject(new Error('unused')),
  mutationRegistry: () => Promise.reject(new Error('unused')),
  peekReady: () => null,
  releaseAll: () => Promise.resolve(),
};

function heldFrames() {
  let next = 1;
  const waiting = new Map<number, (timestampMs: number) => void>();
  return {
    request(run: (timestampMs: number) => void): number {
      const id = next;
      next += 1;
      waiting.set(id, run);
      return id;
    },
    cancel(handle: number): void {
      waiting.delete(handle);
    },
    paint(): void {
      const due = [...waiting.values()];
      waiting.clear();
      for (const run of due) run(0);
    },
  };
}

function recorded(): string[] {
  const outcomes: string[] = [];
  releases.push(
    installExperience(
      createExperienceRecorder({
        os: 'ios',
        now: () => 0,
        metric: (_value, dimensions) => {
          outcomes.push(
            `${dimensions['app.experience.target']}:${dimensions['app.outcome']}`
          );
          return true;
        },
      })
    )
  );
  return outcomes;
}

function Go(props: {
  readonly to: string;
  readonly label: string;
}): JSX.Element {
  const navigate = useNavigate();
  return (
    <SampleAction testId={props.label} run={() => navigate(props.to)}>
      {props.label}
    </SampleAction>
  );
}

function RoutingProbe(): JSX.Element {
  const routing = useIsRouting();
  return <Observation>{routing() ? 'routing' : 'settled'}</Observation>;
}

function mountReturns() {
  const harness = createHarnessClock();
  const frames = heldFrames();
  const env = clientEnvDouble({
    clock: harness.clock,
    timers: harness.timers,
    frame: frames,
  });
  const history = memoryHistory('/');
  const Router = createRouter({
    history,
    routes: [
      {
        path: '/',
        component: () => <Observation subject="route">Home</Observation>,
      },
      {
        path: '/more',
        component: () => <Observation subject="route">More</Observation>,
      },
      {
        path: '/slow',
        children: () => new Promise<never>(() => undefined),
      },
    ],
  });
  render(() => (
    <ClientEnvProvider env={env} syncEnginePool={unusedPool}>
      <Router>
        {(props) => (
          <>
            <ScreenExperience />
            <RoutingProbe />
            <Loading fallback={<Observation>Loading</Observation>}>
              {props.children}
            </Loading>
            <Go to="/more" label="More" />
            <Go to="/" label="Home" />
            <Go to="/slow" label="Slow" />
          </>
        )}
      </Router>
    </ClientEnvProvider>
  ));
  return { frames, clock: harness.clock };
}

function click(label: string): void {
  fireEvent.click(screen.getByTestId(label));
  flush();
}

test('a return that paints late is still a slow return', () => {
  const outcomes = recorded();
  const { frames, clock } = mountReturns();
  frames.paint();
  click('More');
  frames.paint();
  click('Home');
  clock.advance(250);
  frames.paint();
  expect(outcomes).toContain('screen-return-fast:bad');
});

test('a committed return is not timed as slow when the next navigation is still in flight', () => {
  const outcomes = recorded();
  const { frames, clock } = mountReturns();
  frames.paint();
  click('More');
  frames.paint();
  click('Home');
  click('Slow');
  expect(document.body.textContent).toContain('routing');
  clock.advance(250);
  frames.paint();
  expect(outcomes).not.toContain('screen-return-fast:bad');
});
