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
import type { CancellationFeedback } from '@product/billing-shared/cancellation-feedback';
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
import { createSignal, flush, Show } from 'solid-js';
import { BENEFITS, DAY, inputFor, NOW } from './billing-matrix';
import { NO_ACTIONS } from './billing-screen-fixture';

afterEach(cleanup);

function renderQueuedFeedback(online: boolean, initiallyLoading = false) {
  const clock = createHarnessClock();
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  const [delivery, setDelivery] = createSignal<
    'pending' | 'rejected' | 'confirmed'
  >('pending');
  const [deliveryId, setDeliveryId] = createSignal('original');
  const [loading, setLoading] = createSignal(initiallyLoading);
  const [saved, setSaved] = createSignal<CancellationFeedback>({
    reason: 'price',
    comment: 'Too expensive this month.',
  });
  const answers: CancellationFeedback[] = [];
  render(() => (
    <I18nProvider i18n={i18n}>
      <ClockProvider clock={clock.clock} timers={clock.timers}>
        <TaskContext scope="messages" viewport={{ width: 390, height: 844 }}>
          <CancellationFeedbackForm
            loading={loading()}
            saved={loading() ? null : saved()}
            online={online}
            onDone={() => undefined}
            delivery={delivery()}
            deliveryId={deliveryId()}
            onSave={async (answer) => {
              answers.push(answer);
              return 'retry';
            }}
          />
        </TaskContext>
      </ClockProvider>
    </I18nProvider>
  ));
  return { answers, setDelivery, setDeliveryId, setLoading, setSaved };
}

// regression: billing-feedback-rejection-reports-success
test.each([true, false])(
  'a refused saved answer allows retry without claiming success (online=%s)',
  async (online) => {
    const { answers, setDelivery, setDeliveryId } =
      renderQueuedFeedback(online);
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
    ).toBeNull();
    expect(screen.queryByTestId('toast-retry')).toBeNull();
    const comment = screen.getByTestId('billing-feedback-comment');
    if (!(comment instanceof HTMLTextAreaElement)) {
      throw new Error('feedback comment is not a textarea');
    }
    expect(comment.value).toBe('Too expensive this month.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByTestId('billing-feedback-saved');
    expect(answers).toEqual([
      { reason: 'price', comment: 'Too expensive this month.' },
    ]);
    expect(screen.queryByTestId('billing-feedback-save')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    setDeliveryId('delayed-prior-result');
    flush();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByTestId('billing-feedback-save')).toBeNull();
    setDeliveryId('retry');
    flush();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'cancellation is unchanged'
    );
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
    expect(answers).toHaveLength(1);
  }
);

test('a delayed saved answer cannot be replaced by a blank submission while loading', () => {
  const { answers, setLoading, setDelivery } = renderQueuedFeedback(true, true);
  const save = screen.getByTestId('billing-feedback-save');
  expect(save).toBeDisabled();
  expect(screen.getByTestId('billing-feedback-comment')).toBeDisabled();
  fireEvent.click(save);
  setLoading(false);
  flush();
  expect(screen.queryByTestId('billing-feedback-save')).toBeNull();
  expect(screen.getByTestId('billing-feedback-saved')).toHaveTextContent(
    'Waiting to share'
  );
  setDelivery('confirmed');
  flush();
  expect(screen.getByTestId('billing-feedback-saved')).toHaveTextContent(
    'Thank you'
  );
  expect(answers).toHaveLength(0);
});

function renderBillingFeedback(
  width: number,
  input: BillingViewInput,
  saved: CancellationFeedback | null = null,
  delivery: 'pending' | 'confirmed' | null = null
) {
  const clock = createHarnessClock();
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  const save = mock(async (_answer: CancellationFeedback): Promise<void> => {});
  const manage = mock(async () => undefined);
  const [subscription, setSubscription] = createSignal<string | null>('first');
  const [size, resize] = createSignal(width);
  const viewport = {
    get width() {
      return size();
    },
    get height() {
      return size() === 320 ? 568 : 844;
    },
  };
  render(() => (
    <I18nProvider i18n={i18n}>
      <ClockProvider clock={clock.clock} timers={clock.timers}>
        <TaskContext scope="conversation" viewport={viewport}>
          <BillingScreenView
            view={buildBillingView(input)}
            benefits={BENEFITS}
            offer={SUBSCRIPTION_OFFER}
            locale="en-US"
            formatDate={(ms) => new Date(ms).toISOString().slice(0, 10)}
            actions={{ ...NO_ACTIONS, manage }}
            cancellationFeedback={(done) => (
              <Show when={subscription()} keyed>
                {(_id) => (
                  <CancellationFeedbackForm
                    onDone={done}
                    saved={saved}
                    delivery={delivery}
                    online={input.online}
                    onSave={save}
                  />
                )}
              </Show>
            )}
          />
        </TaskContext>
      </ClockProvider>
    </I18nProvider>
  ));
  return { save, manage, resize, setSubscription };
}

test('a different subscription starts closed and a late save cannot replace its draft', async () => {
  const { save, resize, setSubscription } = renderBillingFeedback(
    320,
    inputFor('account', 'canceling', true, true)
  );
  const saving = Promise.withResolvers<void>();
  save.mockImplementationOnce(() => saving.promise);
  const open = () =>
    fireEvent.click(screen.getByTestId('billing-feedback-open'));
  open();
  const first = await screen.findByTestId('billing-feedback-comment');
  fireEvent.input(first, { target: { value: 'First account' } });
  fireEvent.click(screen.getByTestId('billing-feedback-save'));
  resize(1440);
  flush();
  setSubscription('second');
  flush();
  expect(screen.queryByRole('dialog')).toBeNull();
  open();
  const second = await screen.findByTestId('billing-feedback-comment');
  expect(second).toHaveValue('');
  second.focus();
  fireEvent.input(second, { target: { value: 'Second account' } });
  saving.resolve();
  await saving.promise;
  flush();
  expect(document.activeElement).toBe(second);
  expect(second).toHaveValue('Second account');
  expect(screen.queryByTestId('billing-feedback-saved')).toBeNull();
  setSubscription(null);
  flush();
  expect(screen.queryByTestId('billing-feedback-open')).toBeNull();
  setSubscription('second');
  flush();
  expect(screen.queryByRole('dialog')).toBeNull();
  open();
  expect(await screen.findByTestId('billing-feedback-comment')).toHaveValue('');
  expect(save).toHaveBeenCalledTimes(1);
});

test.each([
  [320, 1440],
  [1440, 390],
] as const)(
  'feedback keeps the focused selection and a single save from %dpx to %dpx',
  async (from, to) => {
    const { save, manage, resize } = renderBillingFeedback(
      from,
      inputFor('account', 'canceling', true, true)
    );
    const saving = Promise.withResolvers<void>();
    save.mockImplementationOnce(() => saving.promise);
    fireEvent.click(screen.getByTestId('billing-feedback-open'));
    const dialog = await screen.findByRole('dialog');
    const comment = within(dialog).getByTestId('billing-feedback-comment');
    if (!(comment instanceof HTMLTextAreaElement))
      throw new Error('Expected a feedback comment');
    comment.focus();
    fireEvent.input(comment, { target: { value: 'Taking a break.' } });
    comment.setSelectionRange(2, 8, 'backward');
    resize(to);
    flush();
    expect(screen.queryByRole('dialog')).toBe(dialog);
    expect(document.activeElement).toBe(comment);
    expect(comment).toHaveValue('Taking a break.');
    expect(comment.selectionStart).toBe(2);
    expect(comment.selectionEnd).toBe(8);
    expect(comment.selectionDirection).toBe('backward');
    fireEvent.click(screen.getByTestId('billing-feedback-save'));
    resize(from);
    flush();
    expect(comment).toBeDisabled();
    fireEvent.click(screen.getByTestId('billing-feedback-save'));
    saving.resolve();
    const done = await screen.findByTestId('billing-feedback-done');
    resize(to);
    flush();
    expect(document.activeElement).toBe(done);
    expect(screen.getByTestId('billing-feedback-saved')).toHaveTextContent(
      'Waiting to share'
    );
    fireEvent.click(done);
    flush();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByTestId('billing-feedback-open')
    );
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({
      reason: '',
      comment: 'Taking a break.',
    });
    expect(manage).not.toHaveBeenCalled();
  }
);

test.each([390, 1440])(
  'a failed save has one inline retry, then Done restores focus at %dpx',
  async (width) => {
    const { save, manage, resize } = renderBillingFeedback(
      width,
      inputFor('account', 'canceling', true, true)
    );
    const retry = Promise.withResolvers<void>();
    save.mockRejectedValueOnce(new Error('Private storage failure'));
    save.mockImplementationOnce(() => retry.promise);
    const launch = screen.getByRole('button', { name: 'Give feedback' });
    launch.focus();
    fireEvent.click(launch);
    const sheet = within(await screen.findByRole('dialog'));
    const comment = sheet.getByTestId('billing-feedback-comment');
    fireEvent.input(comment, { target: { value: 'Taking a break.' } });
    fireEvent.click(sheet.getByRole('button', { name: 'Save feedback' }));
    const error = await screen.findByRole('alert');
    expect(sheet.queryByRole('alert')).toBe(error);
    expect(error).toHaveTextContent('Your answer is still here');
    expect(error).toHaveTextContent('your cancellation is unchanged');
    expect(error).not.toHaveTextContent('Private storage failure');
    expect(screen.queryByTestId('toast')).toBeNull();
    expect(comment).toHaveValue('Taking a break.');
    expect(sheet.queryByRole('button', { name: 'Save feedback' })).toBeNull();
    const again = sheet.getByRole('button', { name: 'Try again' });
    again.focus();
    resize(width === 390 ? 1440 : 390);
    flush();
    expect(screen.getByRole('alert')).toBe(error);
    expect(document.activeElement).toBe(again);
    fireEvent.click(again);
    fireEvent.click(again);
    flush();
    expect(save).toHaveBeenCalledTimes(2);
    expect(comment).toBeDisabled();
    retry.resolve();
    const done = await sheet.findByRole('button', { name: 'Done' });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(sheet.getByTestId('billing-feedback-saved')).toHaveTextContent(
      'Waiting to share'
    );
    expect(save).toHaveBeenLastCalledWith({
      reason: '',
      comment: 'Taking a break.',
    });
    fireEvent.click(done);
    flush();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(launch);
    expect(save).toHaveBeenCalledTimes(2);
    expect(manage).not.toHaveBeenCalled();
    expect(screen.getByTestId(Handles.billingStatus)).toHaveTextContent(
      'Canceled'
    );
  }
);

test.each([
  [390, true, 'confirmed', 'Thank you'],
  [1440, true, 'pending', 'Waiting to share'],
  [390, false, 'pending', 'when the connection returns'],
] as const)(
  'unchanged feedback has Done and editing can be undone at %dpx, online=%s, %s',
  async (width, online, delivery, message) => {
    const { save } = renderBillingFeedback(
      width,
      { ...inputFor('account', 'canceling', true, true), online },
      { reason: 'price', comment: 'Maybe next season.' },
      delivery
    );
    fireEvent.click(screen.getByTestId('billing-feedback-open'));
    const sheet = within(await screen.findByRole('dialog'));
    const comment = sheet.getByTestId('billing-feedback-comment');
    const status = sheet.getByTestId('billing-feedback-saved');
    expect(status).toHaveTextContent(message);
    expect(
      status.compareDocumentPosition(comment) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(sheet.queryByTestId('billing-feedback-save')).toBeNull();
    expect(sheet.getByRole('button', { name: 'Done' })).toBeEnabled();
    fireEvent.input(comment, { target: { value: 'Changed.' } });
    flush();
    expect(sheet.queryByTestId('billing-feedback-saved')).toBeNull();
    expect(sheet.getByRole('button', { name: 'Save feedback' })).toBeEnabled();
    fireEvent.input(comment, { target: { value: 'Maybe next season.' } });
    flush();
    expect(sheet.queryByTestId('billing-feedback-save')).toBeNull();
    fireEvent.click(sheet.getByRole('button', { name: 'Done' }));
    expect(save).not.toHaveBeenCalled();
  }
);

test('editing a queued answer saves the changed comment and keeps the reason', async () => {
  const { save } = renderBillingFeedback(
    390,
    { ...inputFor('account', 'canceling', true, true), online: false },
    { reason: 'price', comment: 'Maybe next season.' },
    'pending'
  );
  fireEvent.click(screen.getByTestId('billing-feedback-open'));
  const sheet = within(await screen.findByRole('dialog'));
  const comment = sheet.getByTestId('billing-feedback-comment');
  fireEvent.input(comment, { target: { value: 'Next month.' } });
  flush();
  fireEvent.click(sheet.getByTestId('billing-feedback-save'));
  await sheet.findByRole('button', { name: 'Done' });
  expect(sheet.getByTestId('billing-feedback-saved')).toHaveTextContent(
    'when the connection returns'
  );
  expect(save).toHaveBeenCalledWith({
    reason: 'price',
    comment: 'Next month.',
  });
  fireEvent.click(sheet.getByRole('button', { name: 'Done' }));
  fireEvent.click(screen.getByTestId('billing-feedback-open'));
  flush();
  expect(screen.getByTestId('billing-feedback-comment')).toHaveValue(
    'Next month.'
  );
  expect(screen.queryByTestId('billing-feedback-save')).toBeNull();
  expect(save).toHaveBeenCalledTimes(1);
});

test('an optional blank first answer is saved once', async () => {
  const { save } = renderBillingFeedback(
    1440,
    inputFor('account', 'canceling', true, true)
  );
  fireEvent.click(screen.getByTestId('billing-feedback-open'));
  const sheet = within(await screen.findByRole('dialog'));
  fireEvent.click(sheet.getByTestId('billing-feedback-save'));
  await sheet.findByRole('button', { name: 'Done' });
  expect(save).toHaveBeenCalledWith({ reason: '', comment: '' });
  expect(sheet.queryByTestId('billing-feedback-save')).toBeNull();
  expect(save).toHaveBeenCalledTimes(1);
});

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

test.each(['rejected', 'confirmed'] as const)(
  'a %s delivery for the latest edit can precede the saved answer read',
  async (status) => {
    const { answers, setDelivery, setDeliveryId, setSaved } =
      renderQueuedFeedback(true);
    const comment = screen.getByTestId('billing-feedback-comment');
    fireEvent.input(comment, { target: { value: 'Edited while queued.' } });
    flush();
    fireEvent.click(screen.getByRole('button', { name: 'Save feedback' }));
    await screen.findByRole('button', { name: 'Done' });
    setDelivery(status);
    flush();
    expect(screen.getByTestId('billing-feedback-saved')).toHaveTextContent(
      'Waiting to share'
    );
    setDeliveryId('retry');
    flush();
    expect(comment).toHaveValue('Edited while queued.');
    expect(answers).toEqual([
      { reason: 'price', comment: 'Edited while queued.' },
    ]);
    if (status === 'confirmed') {
      expect(screen.getByTestId('billing-feedback-saved')).toHaveTextContent(
        'Thank you'
      );
      expect(screen.queryByTestId('billing-feedback-save')).toBeNull();
      setSaved({ reason: 'price', comment: 'Edited while queued.' });
      flush();
      setSaved({ reason: 'price', comment: 'Changed on another device.' });
      flush();
      expect(comment).toHaveValue('Changed on another device.');
      expect(answers).toHaveLength(1);
    } else {
      expect(screen.queryByTestId('billing-feedback-saved')).toBeNull();
      expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
      expect(screen.queryByTestId('toast')).toBeNull();
    }
  }
);
