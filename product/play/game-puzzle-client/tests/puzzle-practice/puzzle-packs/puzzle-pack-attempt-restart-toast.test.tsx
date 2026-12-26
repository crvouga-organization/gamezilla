import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ContentPositionConfirm } from '@product/game-puzzle-client/content-kept-positions';
import { PuzzlePackAttemptRestartConfirm } from '@product/game-puzzle-client/puzzle-pack-attempt-restart';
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
      <PuzzlePackAttemptRestartConfirm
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
    <PuzzlePackAttemptRestartConfirm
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
