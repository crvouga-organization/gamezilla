import { afterEach, expect, mock, test } from 'bun:test';
import { ContentAttemptRestartConfirm } from '@libs/game-puzzle-client-ts/content-attempt-restart';
import { ContentPositionConfirm } from '@libs/game-puzzle-client-ts/content-kept-positions';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';

afterEach(cleanup);

function mount(body: () => JSX.Element): void {
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="conversation" viewport={{ width: 414, height: 506 }}>
        {body()}
      </TaskContext>
    </ClockProvider>
  ));
}

test('confirming puzzle restart closes the modal, opens the new attempt, and shows a toast instead of a success modal', async () => {
  const [asking, setAsking] = createSignal(true);
  const [mounted, setMounted] = createSignal(true);
  const close = mock(() => setAsking(false));
  const open = mock(() => setMounted(false));
  const restart = mock(() => Promise.resolve());
  mount(() => (
    <Show when={mounted()}>
      <ContentAttemptRestartConfirm
        tools={{
          asking,
          close,
          restart,
          open,
        }}
      />
    </Show>
  ));
  fireEvent.click(screen.getByTestId('content-restart-confirm'));
  await waitFor(() =>
    expect(screen.getByTestId('toast').textContent).toContain(
      'New attempt saved'
    )
  );
  expect(restart).toHaveBeenCalledTimes(1);
  expect(close).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
});

test('closing puzzle restart while saving notifies with a toast without switching the board', async () => {
  const [asking, setAsking] = createSignal(true);
  const open = mock();
  let finish: () => void = () => undefined;
  mount(() => (
    <ContentAttemptRestartConfirm
      tools={{
        asking,
        close: () => setAsking(false),
        restart: () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
        open,
      }}
    />
  ));
  fireEvent.click(screen.getByTestId('content-restart-confirm'));
  setAsking(false);
  finish();
  await waitFor(() =>
    expect(screen.getByTestId('toast').textContent).toContain(
      'New attempt saved'
    )
  );
  expect(open).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
});

test('confirming a saved puzzle position closes the modal and shows a toast instead of a success modal', async () => {
  const [visible, setVisible] = createSignal(true);
  const close = mock(() => setVisible(false));
  const choose = mock(() => Promise.resolve());
  mount(() => (
    <ContentPositionConfirm
      choice={{
        visible,
        close,
        choose,
      }}
    />
  ));
  fireEvent.click(screen.getByTestId('content-position-confirm'));
  await waitFor(() =>
    expect(screen.getByTestId('toast').textContent).toContain('Position chosen')
  );
  expect(choose).toHaveBeenCalledTimes(1);
  expect(close).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
});
