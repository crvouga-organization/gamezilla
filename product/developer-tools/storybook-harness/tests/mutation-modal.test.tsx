import { describe, expect, mock, test } from 'bun:test';
import type { MutationStateTransition } from '@platform/ui-client/mutation-lifecycle';
import { useMutationLifecycle } from '@platform/ui-client/mutation-lifecycle';
import {
  MutationModal,
  resolveMutationSurfaceClose,
} from '@platform/ui-client/mutation-modal';
import { explainedError } from '@platform/ui-client/mutation-outcome-unknown-error';
import { SurfaceStackProvider } from '@platform/ui-client/surface-stack';
import { LOADING_FACE_DELAY_MS } from '@platform/ui-client/use-slow-loading';
import { fireEvent, screen } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { createSignal, Show } from 'solid-js';
import { mustQuery, renderUi } from './render';

const UNEXPLAINED =
  "This didn't go through. Check your connection and try again.";

function mount(args: {
  operation: () => Promise<void>;
  onClose?: () => void;
  onSuccess?: () => void;
  onPhaseChange?: (t: MutationStateTransition) => void;
}) {
  return renderUi(() => (
    <SurfaceStackProvider>
      <MutationModal
        visible
        onClose={args.onClose ?? (() => {})}
        onSuccess={args.onSuccess}
        onPhaseChange={args.onPhaseChange}
        title="Stop space?"
        subject="Friday games"
        message="Everyone will leave."
        submitLabel="Stop space"
        variant="destructive"
        operation={args.operation}
        loadingLabel="Ending…"
        successTitle="Space stopped"
        successBody="Everyone is out."
        submitDataSet={{ testid: 'submit' }}
        successDataSet={{ testid: 'success' }}
        dismissDataSet={{ testid: 'dismiss' }}
      />
    </SurfaceStackProvider>
  ));
}

function phaseDialog(phase: string): Element | null {
  return document.querySelector(
    `[data-component="MutationModal"][data-phase="${phase}"]`
  );
}

function registerWaitDialog(): void {
  test('a long wait fades in a wait dialog of its own and Escape only closes', async () => {
    const user = userEvent.setup();
    const onClose = mock();
    const r = mount({
      operation: () =>
        new Promise<void>((resolve) => {
          r.timers.setTimeout(resolve, 500);
        }),
      onClose,
    });
    expect(
      screen.getByRole('dialog', { name: 'Stop space?' })
    ).toBeInTheDocument();
    const confirmDialog = mustQuery(
      '[data-component="MutationModal"][data-phase="idle"]'
    );
    expect(phaseDialog('loading')).toBeNull();
    expect(screen.getByText('Everyone will leave.')).toBeInTheDocument();
    const submit = screen.getByTestId('submit');
    expect(submit).toHaveAttribute('data-intent', 'danger');
    expect(submit).toHaveAttribute('data-agent-confirm', 'Stop space');
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();

    fireEvent.click(submit);
    r.clock.advance(LOADING_FACE_DELAY_MS - 1);
    expect(screen.queryByText('Ending…')).toBeNull();
    expect(screen.getByText('Everyone will leave.')).toBeInTheDocument();
    expect(phaseDialog('loading')).toBeNull();
    r.clock.advance(1);
    expect(await screen.findByText('Ending…')).toBeInTheDocument();
    const waitDialog = mustQuery(
      '[data-component="MutationModal"][data-phase="loading"]'
    );
    expect(waitDialog).not.toBe(confirmDialog);
    expect(waitDialog.contains(confirmDialog)).toBe(false);
    // regression: mutation-modal-traps-unconfirmed-command
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(
      screen.getAllByRole('button', { name: 'Close' }).length
    ).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  });
}

function registerSuccessDialog(): void {
  test('success is a dialog of its own; Done dismisses and fires onSuccess', async () => {
    const onClose = mock();
    const onSuccess = mock();
    const phases: string[] = [];
    const r = mount({
      operation: () =>
        new Promise<void>((resolve) => {
          r.timers.setTimeout(resolve, 500);
        }),
      onClose,
      onSuccess,
      onPhaseChange: (t) => phases.push(t.to),
    });
    const confirmDialog = mustQuery(
      '[data-component="MutationModal"][data-phase="idle"]'
    );
    fireEvent.click(screen.getByTestId('submit'));
    r.clock.advance(LOADING_FACE_DELAY_MS);
    expect(await screen.findByText('Ending…')).toBeInTheDocument();
    r.clock.advance(500 - LOADING_FACE_DELAY_MS);
    const success = await screen.findByTestId('success');
    expect(success).toHaveAttribute('role', 'status');
    expect(
      screen.getByRole('dialog', { name: 'Space stopped' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Stop space?' })).toBeNull();
    expect(success).toHaveTextContent('Everyone is out.');
    expect(success.querySelector('.textHeading')).toBeNull();
    expect(success.querySelector('.textBody')).toHaveTextContent(
      'Everyone is out.'
    );
    expect(success.parentElement?.style.height).toBe('');
    const outcomeDialog = mustQuery(
      '[data-component="MutationModal"][data-phase="success"]'
    );
    expect(outcomeDialog.contains(confirmDialog)).toBe(false);

    fireEvent.click(screen.getByTestId('dismiss'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(phases).toEqual(['loading', 'success']);
  });
}

function registerFocusHandOver(): void {
  test('each dialog takes focus and the opener behind it never gets it back', async () => {
    const [open, setOpen] = createSignal(false);
    const r = renderUi(() => (
      <SurfaceStackProvider>
        <button
          type="button"
          data-testid="opener"
          onClick={() => setOpen(true)}
        >
          Open
        </button>
        <MutationModal
          visible={open()}
          onClose={() => setOpen(false)}
          title="Stop space?"
          message="Everyone will leave."
          submitLabel="Stop space"
          operation={() =>
            new Promise<void>((resolve) => {
              r.timers.setTimeout(resolve, 500);
            })
          }
          loadingLabel="Ending…"
          successTitle="Space stopped"
          successBody="Everyone is out."
          submitDataSet={{ testid: 'submit' }}
        />
      </SurfaceStackProvider>
    ));
    const opener = screen.getByTestId('opener');
    opener.focus();
    fireEvent.click(opener);
    const inDialog = (phase: string): boolean =>
      phaseDialog(phase)
        ?.closest('[data-component="ModalRoot"]')
        ?.contains(document.activeElement) === true;
    expect(await screen.findByTestId('submit')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('submit'));
    r.clock.advance(LOADING_FACE_DELAY_MS);
    await screen.findByText('Ending…');
    expect(inDialog('loading')).toBe(true);
    r.clock.advance(500 - LOADING_FACE_DELAY_MS);
    await screen.findByRole('dialog', { name: 'Space stopped' });
    expect(inDialog('success')).toBe(true);
    expect(document.activeElement).not.toBe(opener);
  });
}

function registerQuickAnswers(): void {
  test('a quick answer goes from the confirm straight to its outcome', async () => {
    const seen = new Set<string>();
    const r = mount({
      operation: () =>
        new Promise<void>((resolve) => {
          r.timers.setTimeout(resolve, LOADING_FACE_DELAY_MS - 100);
        }),
    });
    const record = (): void => {
      if (screen.queryByText('Ending…') !== null) seen.add('loading');
    };
    const observer = new MutationObserver(record);
    observer.observe(document.body, { childList: true, subtree: true });
    fireEvent.click(screen.getByTestId('submit'));
    r.clock.advance(LOADING_FACE_DELAY_MS - 100);
    expect(await screen.findByTestId('success')).toBeInTheDocument();
    observer.disconnect();
    expect(seen.has('loading')).toBe(false);
  });

  test('a quick retry keeps the error on screen until the outcome arrives', async () => {
    let attempt = 0;
    const r = mount({
      operation: () => {
        attempt += 1;
        if (attempt === 1) return Promise.reject(new Error('room is locked'));
        return new Promise<void>((resolve) => {
          r.timers.setTimeout(resolve, LOADING_FACE_DELAY_MS - 100);
        });
      },
    });
    fireEvent.click(screen.getByTestId('submit'));
    expect(await screen.findByText(UNEXPLAINED)).toBeInTheDocument();
    expect(phaseDialog('error')).not.toBeNull();

    const retry = screen.getByTestId('submit');
    expect(retry).toHaveTextContent('Stop space');
    expect(retry).toHaveAttribute('data-intent', 'danger');
    expect(retry).toHaveAttribute('data-agent-confirm', 'Stop space');
    expect(screen.getByRole('dialog')).toHaveTextContent('Friday games');
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(
      true
    );
    expect(retry).not.toHaveFocus();
    fireEvent.click(retry);
    expect(retry).toBeDisabled();
    fireEvent.click(retry);
    expect(attempt).toBe(2);
    expect(phaseDialog('error')).not.toBeNull();
    expect(phaseDialog('loading')).toBeNull();
    expect(screen.getByText(UNEXPLAINED)).toBeInTheDocument();
    expect(screen.getByText('Everyone will leave.')).toBeInTheDocument();
    r.clock.advance(LOADING_FACE_DELAY_MS - 100);
    expect(await screen.findByTestId('success')).toBeInTheDocument();
    expect(phaseDialog('success')).not.toBeNull();
  });
}

function registerOutcomeDialogs(): void {
  test('each outcome is a dialog of its own: nothing inside a dialog swaps, fades or glides', async () => {
    const r = mount({
      operation: () =>
        new Promise<void>((resolve) => {
          r.timers.setTimeout(resolve, LOADING_FACE_DELAY_MS - 100);
        }),
    });
    const confirmDialog = mustQuery(
      '[data-component="MutationModal"][data-phase="idle"]'
    );
    fireEvent.click(screen.getByTestId('submit'));
    r.clock.advance(LOADING_FACE_DELAY_MS - 100);
    expect(await screen.findByTestId('success')).toBeInTheDocument();
    const outcomeDialog = mustQuery(
      '[data-component="MutationModal"][data-phase="success"]'
    );
    expect(outcomeDialog).not.toBe(confirmDialog);
    expect(outcomeDialog.contains(confirmDialog)).toBe(false);
    const closing = document.querySelector(
      '[data-component="MutationModal"][data-phase="idle"]'
    );
    if (closing !== null) {
      expect(closing.closest('[data-component="ModalRoot"]')).toHaveAttribute(
        'inert'
      );
    }
    expect(document.querySelector('[data-component="FadeSwitch"]')).toBeNull();
    expect(
      document.querySelector('[data-component="MutationStateTransition"]')
    ).toBeNull();
  });
}

function registerErrorRetry(): void {
  test('error phase is retryable and cancel closes', async () => {
    const onClose = mock();
    const onError = mock();
    const operation = mock<() => Promise<void>>()
      .mockRejectedValueOnce(new Error('room is locked'))
      .mockResolvedValueOnce(undefined);
    renderUi(() => (
      <SurfaceStackProvider>
        <MutationModal
          visible
          onClose={onClose}
          onError={onError}
          title="Rename"
          message="Pick a new name"
          submitLabel="Save"
          operation={operation}
          successTitle="Renamed"
          errorTitle="Could not rename"
          cancelDataSet={{ testid: 'cancel-refused-command' }}
          errorDataSet={{ testid: 'refused-command' }}
          retryLabel="Retry now"
        />
      </SurfaceStackProvider>
    ));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not rename');
    expect(alert).toHaveTextContent(UNEXPLAINED);
    expect(alert).not.toHaveTextContent('room is locked');
    expect(screen.getByTestId('refused-command')).toBe(alert);
    expect(onError).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('cancel-refused-command'));
    expect(onClose).toHaveBeenCalledTimes(1);

    const retry = screen.getByRole('button', { name: 'Retry now' });
    expect(retry).toHaveAttribute('data-agent-confirm', 'Save');
    expect(screen.getByRole('button', { name: 'Cancel' })).not.toHaveAttribute(
      'data-agent-confirm'
    );
    fireEvent.click(retry);
    expect(operation).toHaveBeenCalledTimes(2);
    expect(await screen.findByText('Renamed')).toBeInTheDocument();
  });
}

function registerChildrenSlot(): void {
  test('custom children replace the message in the idle body', () => {
    renderUi(() => (
      <SurfaceStackProvider>
        <MutationModal
          visible
          onClose={() => {}}
          title="Form"
          message="ignored"
          submitLabel="Save"
          submitDisabled
          operation={() => Promise.resolve()}
          successTitle="Saved"
        >
          <span data-testid="field">field</span>
        </MutationModal>
      </SurfaceStackProvider>
    ));
    expect(screen.getByTestId('field')).toBeInTheDocument();
    expect(screen.queryByText('ignored')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });
}

function registerPhoneLayout(): void {
  test('on a phone a form takes the full dialog width and a confirm stays inset', () => {
    const widths: Record<string, string | null> = {};
    for (const form of [true, false]) {
      const { unmount } = renderUi(
        () => (
          <SurfaceStackProvider>
            <Show
              when={form}
              fallback={
                <MutationModal
                  visible
                  onClose={() => {}}
                  title="Stop space?"
                  message="Everyone leaves."
                  submitLabel="Stop space"
                  operation={() => Promise.resolve()}
                  successTitle="Ended"
                />
              }
            >
              <MutationModal
                visible
                onClose={() => {}}
                title="Rename"
                submitLabel="Save"
                operation={() => Promise.resolve()}
                successTitle="Saved"
              >
                <span>field</span>
              </MutationModal>
            </Show>
          </SurfaceStackProvider>
        ),
        { width: 390, height: 844 }
      );
      widths[form ? 'form' : 'confirm'] = mustQuery(
        '[data-component="ModalContent"]'
      ).getAttribute('data-size');
      unmount();
    }
    expect(widths).toEqual({ form: 'fullWidth', confirm: 'small' });
  });
}

function registerErrorBody(): void {
  test('a refused removal keeps the reason, the form and current permissions', async () => {
    const [allowed, setAllowed] = createSignal(true);
    const operation = mock(() => Promise.reject(new Error('Forbidden')));
    renderUi(() => (
      <SurfaceStackProvider>
        <MutationModal
          visible
          onClose={() => {}}
          onError={() => setAllowed(false)}
          title="Remove?"
          submitLabel="Remove"
          submitDisabled={!allowed()}
          submitDescribedBy="removal-scope"
          variant="destructive"
          cancelLabel="Keep player"
          operation={operation}
          successTitle="Removed"
          errorTitle="Could not remove them"
          errorBody="Only the host can remove people."
        >
          <p id="removal-scope">Alex will leave this game.</p>
        </MutationModal>
      </SurfaceStackProvider>
    ));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Only the host can remove people.');
    expect(alert).not.toHaveTextContent('Forbidden');
    const retry = screen.getByRole('button', { name: 'Remove' });
    expect(retry).toBeDisabled();
    expect(retry).toHaveAccessibleDescription('Alex will leave this game.');
    fireEvent.click(retry);
    expect(operation).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Keep player' })).toBeEnabled();
  });
}

function registerFailureReason(): void {
  const cases = [
    {
      name: 'an explained reason wins over the caller copy',
      error: explainedError('The space is full.'),
      copy: { errorBody: 'Try again later.' },
      told: 'The space is full.',
    },
    {
      name: 'an unexplained failure without copy is a general sentence',
      error: new Error('Forbidden'),
      copy: {},
      told: UNEXPLAINED,
    },
  ];
  test.each(cases)('$name', async ({ error, copy, told }) => {
    renderUi(() => (
      <SurfaceStackProvider>
        <MutationModal
          visible
          onClose={() => {}}
          title="Remove?"
          submitLabel="Remove"
          operation={() => Promise.reject(error)}
          successTitle="Removed"
          {...copy}
        />
      </SurfaceStackProvider>
    ));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    const body = (await screen.findByRole('alert')).textContent;
    const said = [told, error.message, UNEXPLAINED, copy.errorBody].filter(
      (line) => line !== undefined && body.includes(line)
    );
    expect(new Set(said)).toEqual(new Set([told]));
  });
}

function registerSurfaceClose(): void {
  test('re-exports the shared lifecycle and resolves surface close per phase', () => {
    expect(typeof useMutationLifecycle).toBe('function');
    const onClose = mock();
    const dismissSuccess = mock();
    resolveMutationSurfaceClose({ phase: 'loading', onClose, dismissSuccess });
    expect(onClose).toHaveBeenCalledTimes(1);
    resolveMutationSurfaceClose({ phase: 'success', onClose, dismissSuccess });
    expect(dismissSuccess).toHaveBeenCalledTimes(1);
    resolveMutationSurfaceClose({ phase: 'error', onClose, dismissSuccess });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
}

describe('MutationModal', () => {
  registerWaitDialog();
  registerSuccessDialog();
  registerFocusHandOver();
  registerQuickAnswers();
  registerOutcomeDialogs();
  registerErrorRetry();
  registerErrorBody();
  registerFailureReason();
  registerChildrenSlot();
  registerPhoneLayout();
  registerSurfaceClose();
});
