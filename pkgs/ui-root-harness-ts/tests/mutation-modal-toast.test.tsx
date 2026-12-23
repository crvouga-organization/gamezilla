import { expect, mock, test } from 'bun:test';
import { MutationModal } from '@pkgs/ui-root-client-ts/mutation-modal';
import { SurfaceStackProvider } from '@pkgs/ui-root-client-ts/surface-stack';
import { fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, Show } from 'solid-js';
import { renderUi } from './render';

function phaseDialog(phase: string): Element | null {
  return document.querySelector(
    `[data-component="MutationModal"][data-phase="${phase}"]`
  );
}

test('successFeedback="toast" closes the confirm, fires onSuccess, and shows a toast instead of a success modal', async () => {
  const [open, setOpen] = createSignal(true);
  const [mounted, setMounted] = createSignal(true);
  const onClose = mock(() => setOpen(false));
  const onSuccess = mock(() => setMounted(false));
  const seen = new Set<string>();
  const observer = new MutationObserver(() => {
    if (phaseDialog('success') !== null) seen.add('success');
  });
  observer.observe(document.body, { childList: true, subtree: true });
  renderUi(() => (
    <SurfaceStackProvider>
      <Show when={mounted()}>
        <MutationModal
          visible={open()}
          onClose={onClose}
          onSuccess={onSuccess}
          title="Restart this puzzle?"
          message="A new attempt starts at the beginning."
          submitLabel="Restart"
          operation={() => Promise.resolve()}
          successTitle="New attempt saved"
          successFeedback="toast"
          submitDataSet={{ testid: 'submit' }}
        />
      </Show>
    </SurfaceStackProvider>
  ));
  fireEvent.click(screen.getByTestId('submit'));
  const toast = await screen.findByTestId('toast');
  observer.disconnect();
  expect(toast).toHaveTextContent('New attempt saved');
  expect(seen.has('success')).toBe(false);
  expect(phaseDialog('success')).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onSuccess).toHaveBeenCalledTimes(1);
});

test('successFeedback="toast" closed while pending shows the toast without running onSuccess', async () => {
  let finish: () => void = () => undefined;
  const [open, setOpen] = createSignal(true);
  const onSuccess = mock();
  renderUi(() => (
    <SurfaceStackProvider>
      <MutationModal
        visible={open()}
        onClose={() => setOpen(false)}
        onSuccess={onSuccess}
        title="Restart this puzzle?"
        message="A new attempt starts at the beginning."
        submitLabel="Restart"
        operation={() =>
          new Promise<void>((resolve) => {
            finish = resolve;
          })
        }
        successTitle="New attempt saved"
        successFeedback="toast"
        submitDataSet={{ testid: 'submit' }}
      />
    </SurfaceStackProvider>
  ));
  fireEvent.click(screen.getByTestId('submit'));
  setOpen(false);
  finish();
  const toast = await screen.findByTestId('toast');
  expect(toast).toHaveTextContent('New attempt saved');
  expect(onSuccess).not.toHaveBeenCalled();
});

test('successFeedback="toast" keeps errors in the modal and toasts after a successful retry', async () => {
  const [open, setOpen] = createSignal(true);
  const onClose = mock(() => setOpen(false));
  const onSuccess = mock();
  const operation = mock<() => Promise<void>>()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(undefined);
  renderUi(() => (
    <SurfaceStackProvider>
      <MutationModal
        visible={open()}
        onClose={onClose}
        onSuccess={onSuccess}
        title="Restart this puzzle?"
        message="A new attempt starts at the beginning."
        submitLabel="Restart"
        operation={operation}
        successTitle="New attempt saved"
        successFeedback="toast"
        errorTitle="Couldn't restart"
        submitDataSet={{ testid: 'submit' }}
      />
    </SurfaceStackProvider>
  ));
  fireEvent.click(screen.getByTestId('submit'));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    "Couldn't restart"
  );
  expect(screen.queryByTestId('toast')).toBeNull();
  fireEvent.click(screen.getByTestId('submit'));
  expect(await screen.findByTestId('toast')).toHaveTextContent(
    'New attempt saved'
  );
  expect(phaseDialog('success')).toBeNull();
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onSuccess).toHaveBeenCalledTimes(1);
});
