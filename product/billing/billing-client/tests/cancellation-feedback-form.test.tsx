import { afterEach, expect, mock, test } from 'bun:test';
import { setupI18n } from '@lingui/core';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { BillingScreenView } from '@product/billing-client/billing-screen-view';
import {
  type BillingViewInput,
  buildBillingView,
  CHECKOUT_CONFIRMING_MS,
} from '@product/billing-client/billing-view-model';
import { CancellationFeedbackForm } from '@product/billing-client/cancellation-feedback-form';
import { CANCELLATION_COMMENT_LIMIT } from '@product/billing-shared/cancellation-feedback';
import { SUBSCRIPTION_OFFER } from '@product/billing-shared/subscription-offer';
import { Handles } from '@product/test-ids-shared/handles';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { BENEFITS, DAY, inputFor, NOW } from './billing-matrix';

afterEach(cleanup);

// regression: billing-feedback-rejection-reports-success
test.each([true, false])(
  'a refused saved answer allows retry without claiming success (online=%s)',
  async (online) => {
    const clock = createHarnessClock();
    const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
    const [delivery, setDelivery] = createSignal<'pending' | 'rejected'>(
      'pending'
    );
    const answers: unknown[] = [];
    render(() => (
      <I18nProvider i18n={i18n}>
        <ClockProvider clock={clock.clock} timers={clock.timers}>
          <TaskContext scope="messages" viewport={{ width: 390, height: 844 }}>
            <CancellationFeedbackForm
              saved={{ reason: 'price', comment: 'Too expensive this month.' }}
              online={online}
              delivery={delivery()}
              onSave={async (answer) => {
                answers.push(answer);
              }}
            />
          </TaskContext>
        </ClockProvider>
      </I18nProvider>
    ));
    expect(screen.getByTestId('billing-feedback-saved').textContent).toContain(
      online ? 'Waiting to share' : 'will be shared when the connection returns'
    );
    setDelivery('rejected');
    flush();
    expect(screen.queryByTestId('billing-feedback-saved')).toBeNull();
    expect(
      screen.queryByText(/will be shared when the connection returns/)
    ).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain(
      'Your answer is still here'
    );
    expect(
      screen.getByRole('alert').closest('[data-component="ToastStack"]')
    ).not.toBeNull();
    expect(screen.getByTestId('toast-retry')).toBeDefined();
    const comment = screen.getByTestId('billing-feedback-comment');
    if (!(comment instanceof HTMLTextAreaElement)) {
      throw new Error('feedback comment is not a textarea');
    }
    expect(comment.value).toBe('Too expensive this month.');
    fireEvent.click(screen.getByTestId('billing-feedback-save'));
    await Promise.resolve();
    expect(answers).toEqual([
      { reason: 'price', comment: 'Too expensive this month.' },
    ]);
    expect(screen.getByTestId('billing-feedback-save').textContent).toBe(
      'Save feedback'
    );
  }
);

function renderBillingFeedback(width: number, input: BillingViewInput) {
  const clock = createHarnessClock();
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  const save = mock(async () => undefined);
  const manage = mock(async () => undefined);
  render(() => (
    <I18nProvider i18n={i18n}>
      <ClockProvider clock={clock.clock} timers={clock.timers}>
        <TaskContext scope="conversation" viewport={{ width, height: 844 }}>
          <BillingScreenView
            view={buildBillingView(input)}
            benefits={BENEFITS}
            offer={SUBSCRIPTION_OFFER}
            locale="en-US"
            formatDate={(ms) => new Date(ms).toISOString().slice(0, 10)}
            actions={{
              manage,
              subscribe: async () => undefined,
              unlock: () => undefined,
              checkAgain: () => undefined,
            }}
            cancellationFeedback={
              <CancellationFeedbackForm
                saved={null}
                online={input.online}
                onSave={save}
              />
            }
          />
        </TaskContext>
      </ClockProvider>
    </I18nProvider>
  ));
  return { save, manage };
}

test.each([NOW, NOW - CHECKOUT_CONFIRMING_MS])(
  'an unresolved checkout at %d hides feedback for an earlier cancellation',
  (checkoutReturnedAtMs) => {
    renderBillingFeedback(390, {
      ...inputFor('account', 'ended', true, true),
      checkoutReturnedAtMs,
    });
    expect(screen.getByTestId(Handles.billingStatus)).toHaveTextContent(
      /payment/i
    );
    expect(screen.queryByRole('button', { name: 'Give feedback' })).toBeNull();
  }
);

test.each([390, 1440])(
  'feedback opens separately and can be dismissed without saving at %dpx',
  async (width) => {
    const { save, manage } = renderBillingFeedback(width, {
      ...inputFor('account', 'canceling', true, true),
      graceMs: 7 * DAY,
      online: false,
    });
    const status = screen.getByTestId(Handles.billingStatus).textContent ?? '';
    expect(status).toContain('Canceled');
    expect(status).toContain('2026-10-08');
    expect(screen.queryByTestId('billing-feedback-reason')).toBeNull();
    expect(screen.queryByTestId('billing-feedback-comment')).toBeNull();
    const give = screen.getByRole('button', { name: 'Give feedback' });
    give.focus();
    fireEvent.click(give);
    const dialog = await screen.findByRole('dialog', { name: status });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    const comment = within(dialog).getByTestId('billing-feedback-comment');
    const draft = 'x'.repeat(CANCELLATION_COMMENT_LIMIT);
    comment.focus();
    fireEvent.input(comment, { target: { value: draft } });
    flush();
    expect(comment).toHaveValue(draft);
    expect(dialog).toHaveTextContent(
      `${draft.length} / ${CANCELLATION_COMMENT_LIMIT}`
    );
    const heading = within(dialog).getByRole('heading', { name: status });
    expect(heading).toBeVisible();
    expect(
      comment.closest('[data-component="ScrollView"]')?.contains(heading)
    ).toBe(false);
    expect(
      within(dialog).getByText(/optional and will not change it/)
    ).toBeVisible();
    expect(within(dialog).getByText(/leave out payment details/)).toBeVisible();
    fireEvent.keyDown(comment, { key: 'Escape' });
    flush();
    expect(screen.queryByTestId('billing-feedback-comment')).toBeNull();
    expect(document.activeElement).toBe(give);
    expect(screen.getByTestId(Handles.billingStatus)).toHaveTextContent(status);
    expect(screen.getByTestId(Handles.billingManage)).toBeVisible();
    fireEvent.click(give);
    flush();
    expect(screen.getByTestId('billing-feedback-comment')).toHaveValue(draft);
    expect(save).not.toHaveBeenCalled();
    expect(manage).not.toHaveBeenCalled();
  }
);
