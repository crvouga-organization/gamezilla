import { expect, test } from 'bun:test';
import type { RefundAdjustment } from '@platform/payments-paddle-shared/refund-plan';
import { planPaddleRefund } from '@platform/payments-paddle-shared/refund-plan';

const ITEMS = [
  { id: 'txnitm_subscription', totals: { total: '700' } },
  { id: 'txnitm_second', totals: { total: '300' } },
];
const PARTIAL: RefundAdjustment = {
  action: 'refund',
  status: 'approved',
  items: [{ item_id: 'txnitm_subscription', totals: { total: '200' } }],
};

test('an approved partial refund leaves the unpaid balance to return', () => {
  // regression: paddle-partial-refund-blocks-settlement
  expect(planPaddleRefund([PARTIAL], ITEMS)).toEqual({
    type: 'partial',
    tax_mode: 'internal',
    items: [
      { item_id: 'txnitm_subscription', type: 'partial', amount: '500' },
      { item_id: 'txnitm_second', type: 'partial', amount: '300' },
    ],
  });
});

test('a pending approval waits; a rejected refund can be attempted again', () => {
  expect(
    planPaddleRefund([{ ...PARTIAL, status: 'pending_approval' }], ITEMS)
  ).toBeNull();
  expect(planPaddleRefund([{ ...PARTIAL, status: 'rejected' }], ITEMS)).toEqual(
    { type: 'full' }
  );
  expect(planPaddleRefund([], ITEMS)).toEqual({ type: 'full' });
});

test('several approved refunds settle each item without another charge', () => {
  const rest = {
    ...PARTIAL,
    items: [
      { item_id: 'txnitm_subscription', totals: { total: '500' } },
      { item_id: 'txnitm_second', totals: { total: '300' } },
    ],
  };
  expect(planPaddleRefund([PARTIAL, rest], ITEMS)).toBeNull();
});

test('unrecognized adjustments cannot be treated as an unrefunded payment', () => {
  for (const action of ['', 'refund ', 'unrecognized'])
    expect(() => planPaddleRefund([{ ...PARTIAL, action }], ITEMS)).toThrow(
      'paddle:'
    );
});
