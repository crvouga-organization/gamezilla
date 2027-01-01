import { afterEach, expect, mock, test } from 'bun:test';
import { buildBillingView } from '@product/billing-client/billing-view-model';
import { StoreRestoreError } from '@product/billing-client/manage-subscription';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { inputFor, type RowKind } from './billing-matrix';
import { NO_ACTIONS, renderView } from './billing-screen-fixture';

afterEach(cleanup);

const SIZES = [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
];

function expectNoSale(): void {
  expect(screen.queryByTestId(Handles.billingSubscribe)).toBeNull();
  expect(screen.queryByTestId(Handles.billingPricing)).toBeNull();
  expect(screen.queryByTestId(Handles.billingSubscribeTerms)).toBeNull();
  expect(screen.queryByTestId(Handles.billingBenefits)).toBeNull();
  expect(screen.queryByText(/Start .*free trial/i)).toBeNull();
}

function expectWaiting(): void {
  expectNoSale();
  expect(screen.getByTestId(Handles.subscriptionEntitlement)).toHaveAttribute(
    'data-entitlement',
    'none'
  );
  expect(screen.queryByText('No subscription yet.')).toBeNull();
  expect(screen.queryByText('Purchases restored')).toBeNull();
}

function restoreFixture(viewport: { width: number; height: number }) {
  const [kind, setKind] = createSignal<RowKind>('none');
  const [online, setOnline] = createSignal(true);
  const request = Promise.withResolvers<'restored' | 'empty'>();
  const restore = mock(() => request.promise);
  const checkAgain = mock(async () => true);
  const subscribe = mock(async () => undefined);
  const view = () =>
    buildBillingView({
      ...inputFor('account', kind(), true, kind() !== 'none'),
      online: online(),
    });
  const { clock } = renderView(
    view,
    { ...NO_ACTIONS, restore, checkAgain, subscribe },
    viewport
  );
  const button = screen.getByRole('button', { name: 'Restore purchases' });
  fireEvent.click(button);
  flush();
  return {
    setKind,
    setOnline,
    request,
    restore,
    checkAgain,
    subscribe,
    button,
    clock,
  };
}

test.each(SIZES)(
  'paused sales describe the available billing portal once at %j',
  (viewport) => {
    const manage = mock(async () => undefined);
    const [canSubscribe, setCanSubscribe] = createSignal(false);
    renderView(
      () =>
        buildBillingView({
          ...inputFor('account', 'none', true, true),
          canSubscribe: canSubscribe(),
        }),
      { ...NO_ACTIONS, manage },
      viewport
    );
    expectNoSale();
    expect(screen.getByTestId(Handles.billingStatus)).toHaveTextContent(
      "Subscriptions aren't available right now."
    );
    expect(screen.queryByText('No subscription yet.')).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Manage subscription' })
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Billing options' }));
    expect(manage).toHaveBeenCalledTimes(1);
    setCanSubscribe(true);
    flush();
    expect(screen.getByTestId(Handles.billingSubscribe)).toBeEnabled();
    expect(
      screen.queryByText("Subscriptions aren't available right now.")
    ).toBeNull();
  }
);

test.each(SIZES)(
  'restore and verification never offer a purchase before access syncs at %j',
  async (viewport) => {
    const { request, restore, subscribe, checkAgain, setKind, button } =
      restoreFixture(viewport);
    expectWaiting();
    expect(screen.getByTestId(Handles.billingStatus)).toHaveTextContent(
      'Restoring'
    );
    fireEvent.click(button);
    expect(restore).toHaveBeenCalledTimes(1);
    request.resolve('restored');
    const verify = await screen.findByTestId(Handles.billingCheckAgain);
    expectWaiting();
    expect(screen.getByTestId(Handles.billingStatus)).toHaveTextContent(
      'Checking your subscription'
    );
    expect(
      screen.queryByRole('button', { name: 'Restore purchases' })
    ).toBeNull();
    fireEvent.click(verify);
    await waitFor(() => expect(checkAgain).toHaveBeenCalledTimes(1));
    for (const stale of ['incomplete', 'ended'] as const) {
      setKind(stale);
      flush();
      expectWaiting();
      expect(screen.getByTestId(Handles.billingCheckAgain)).toBeEnabled();
    }
    setKind('active');
    flush();
    expect(screen.getByTestId(Handles.subscriptionEntitlement)).toHaveAttribute(
      'data-entitlement',
      'active'
    );
    expect(await screen.findByText('Purchases restored')).toBeVisible();
    expect(screen.queryByTestId(Handles.billingCheckAgain)).toBeNull();
    expect(screen.queryByTestId(Handles.billingSubscribe)).toBeNull();
    expect(screen.getByTestId(Handles.billingManage)).toHaveTextContent(
      'Manage subscription'
    );
    expect(subscribe).not.toHaveBeenCalled();
  }
);

test.each(SIZES)(
  'a partial restore keeps checking and retries the remainder even after access arrives at %j',
  async (viewport) => {
    const { request, restore, subscribe, setKind, setOnline } =
      restoreFixture(viewport);
    request.reject(new StoreRestoreError(true));
    const retry = await screen.findByTestId('toast-retry');
    expect(screen.getByTestId('toast')).toHaveTextContent(
      'Some purchases were restored'
    );
    expectWaiting();
    setOnline(false);
    flush();
    expectWaiting();
    expect(screen.getByTestId(Handles.billingStatus)).toHaveTextContent(
      'Reconnect'
    );
    expect(screen.queryByTestId(Handles.billingCheckAgain)).toBeNull();
    fireEvent.click(retry);
    expect(restore).toHaveBeenCalledTimes(1);
    setOnline(true);
    flush();
    expectWaiting();
    expect(screen.getByTestId(Handles.billingCheckAgain)).toBeEnabled();
    setKind('trialing');
    flush();
    expect(screen.getByTestId(Handles.subscriptionEntitlement)).toHaveAttribute(
      'data-entitlement',
      'active'
    );
    expect(screen.queryByText('Purchases restored')).toBeNull();
    restore.mockResolvedValueOnce('restored');
    fireEvent.click(screen.getByTestId('toast-retry'));
    expect(await screen.findByText('Purchases restored')).toBeVisible();
    expect(restore).toHaveBeenCalledTimes(2);
    expect(subscribe).not.toHaveBeenCalled();
  }
);

test('an empty store returns the ordinary offer and explains how to find missing receipts', async () => {
  const { request, subscribe } = restoreFixture({ width: 390, height: 844 });
  expectWaiting();
  request.resolve('empty');
  expect(await screen.findByTestId('toast')).toHaveTextContent(
    'No purchases found'
  );
  expect(screen.getByTestId(Handles.billingSubscribe)).toBeEnabled();
  expect(subscribe).not.toHaveBeenCalled();
});

test.each([true, false])(
  'a late receipt keeps checkout closed after the button times out, retry %s',
  async (retry) => {
    const { clock, request, restore, subscribe } = restoreFixture({
      width: 390,
      height: 844,
    });
    clock.advance(20_000);
    flush();
    expectWaiting();
    expect(screen.getByTestId('toast')).toHaveTextContent('Not confirmed yet');
    if (retry) fireEvent.click(screen.getByTestId('toast-retry'));
    expect(restore).toHaveBeenCalledTimes(1);
    request.resolve('restored');
    await screen.findByTestId(Handles.billingCheckAgain);
    expectWaiting();
    expect(screen.queryByTestId('toast-retry')).toBeNull();
    expect(subscribe).not.toHaveBeenCalled();
  }
);

test('a failed status check does not reopen checkout after a completed receipt', async () => {
  const { checkAgain, request, subscribe } = restoreFixture({
    width: 1440,
    height: 900,
  });
  request.resolve('restored');
  checkAgain.mockResolvedValueOnce(false);
  fireEvent.click(await screen.findByTestId(Handles.billingCheckAgain));
  expect(
    await screen.findByTestId(Handles.billingActionFailure)
  ).toHaveTextContent('Not confirmed yet');
  expectWaiting();
  expect(screen.getByTestId(Handles.billingCheckAgain)).toBeEnabled();
  expect(subscribe).not.toHaveBeenCalled();
});
