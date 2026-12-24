import { afterEach, expect, test } from 'bun:test';
import { toConfigurationDraft } from '@product/synthetic-population-client/synthetic-population-configuration';
import { SyntheticPopulationSettingsScreenView } from '@product/synthetic-population-client/synthetic-population-settings-screen-view';
import { SyntheticUserInspectorScreenView } from '@product/synthetic-population-client/synthetic-user-inspector-screen-view';
import { SyntheticUserReplayScreenView } from '@product/synthetic-population-client/synthetic-user-replay-screen-view';
import { DEFAULT_SYNTHETIC_POPULATION_CONFIG } from '@product/synthetic-population-shared/config';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { flush } from 'solid-js';

afterEach(cleanup);

const router: AppRouter = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

function mount(screenView: () => JSX.Element): void {
  const harness = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext
        scope="conversation"
        viewport={{ width: 390, height: 844 }}
        destination={router}
      >
        {screenView()}
      </TaskContext>
    </ClockProvider>
  ));
}

async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  flush();
}

function settingsView(onSave: () => Promise<void>): () => JSX.Element {
  return () => (
    <SyntheticPopulationSettingsScreenView
      ready
      loading={false}
      failed={false}
      onRetry={() => undefined}
      fields={toConfigurationDraft(DEFAULT_SYNTHETIC_POPULATION_CONFIG)}
      canSave
      onChangeField={() => undefined}
      onSave={onSave}
      onCancel={() => undefined}
    />
  );
}

test('a refused save stays inline until the user retries with Save', async () => {
  let saves = 0;
  mount(
    settingsView(() => {
      saves += 1;
      return saves === 1
        ? Promise.reject(new Error('refused'))
        : Promise.resolve();
    })
  );
  const save = screen.getByTestId('synthetic-population-save');
  fireEvent.click(save);
  await settle();

  expect(saves).toBe(1);
  expect(screen.queryByTestId('toast')).toBeNull();
  expect(screen.getByRole('alert').textContent).toContain(
    "Couldn't save population settings"
  );
  expect(save.textContent).toBe('Save synthetic population');

  fireEvent.click(save);
  await settle();

  expect(saves).toBe(2);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByTestId('toast').textContent).toBe(
    'Population settings saved'
  );
  expect(save.textContent).toBe('Save synthetic population');
});

function replayView(onReplay: () => Promise<void>): () => JSX.Element {
  return () => (
    <SyntheticUserReplayScreenView
      user={undefined}
      result={null}
      onReplay={onReplay}
    />
  );
}

test('a replay that worked says nothing: the table is the answer', async () => {
  mount(replayView(() => Promise.resolve()));
  fireEvent.click(screen.getByTestId('synthetic-population-replay'));
  await settle();

  expect(screen.queryByTestId('toast')).toBeNull();
});

test('a replay that failed is a toast with Try again', async () => {
  mount(replayView(() => Promise.reject(new Error('refused'))));
  fireEvent.click(screen.getByTestId('synthetic-population-replay'));
  await settle();

  expect(screen.getByTestId('toast').textContent).toContain(
    "Couldn't replay decisions"
  );
  expect(screen.queryByTestId('toast-retry')).not.toBeNull();
});

function inspectorView(onInspect: () => Promise<void>): () => JSX.Element {
  return () => (
    <SyntheticUserInspectorScreenView
      user={undefined}
      snapshot={null}
      loading={false}
      failed={false}
      onRefresh={() => undefined}
      onInspect={onInspect}
    />
  );
}

test('a requested capture is a toast; a refused one offers Try again', async () => {
  let requests = 0;
  mount(
    inspectorView(() => {
      requests += 1;
      return requests === 1
        ? Promise.reject(new Error('refused'))
        : Promise.resolve();
    })
  );
  fireEvent.click(screen.getByTestId('synthetic-population-inspect'));
  await settle();

  expect(screen.getByTestId('toast').textContent).toContain(
    "Couldn't request a capture"
  );

  fireEvent.click(screen.getByTestId('toast-retry'));
  await settle();

  expect(requests).toBe(2);
  expect(screen.getByTestId('toast').textContent).toBe('Capture requested');
});
