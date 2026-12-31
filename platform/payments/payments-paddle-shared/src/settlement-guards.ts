import {
  isAdjustmentAction,
  type RefundAdjustment,
  type RefundLineItem,
} from './refund-plan';
import { arrayOf, isRecord, isString } from './value-guards';

export type PaddlePaidTransaction = {
  readonly customer_id: string;
  readonly status: string;
  readonly id: string;
  readonly currency_code: string;
  readonly details: { readonly totals: { readonly grand_total: string } };
  readonly payments: readonly {
    readonly captured_at?: string | null;
    readonly status: string;
  }[];
};

export type PaddleAdjustmentRow = {
  readonly id: string;
  readonly transaction_id: string;
  readonly currency_code: string;
  readonly action: string;
  readonly status: string;
  readonly totals: { readonly total: string };
};

export type PaddleRefundTransaction = {
  readonly currency_code: string;
  readonly id: string;
  readonly details: {
    readonly totals: { readonly grand_total: string };
    readonly line_items: readonly RefundLineItem[];
  };
};

function isPayment(
  value: unknown
): value is PaddlePaidTransaction['payments'][number] {
  return (
    isRecord(value) &&
    isString(value['status']) &&
    (value['status'] !== 'captured' || isString(value['captured_at']))
  );
}

const isPayments = arrayOf(isPayment);

export function isPaddlePaidTransaction(
  value: unknown
): value is PaddlePaidTransaction {
  return (
    isRecord(value) &&
    isString(value['id']) &&
    isString(value['customer_id']) &&
    isString(value['status']) &&
    isString(value['currency_code']) &&
    /^[A-Z]{3}$/.test(value['currency_code']) &&
    isPayments(value['payments']) &&
    isRecord(value['details']) &&
    isRecord(value['details']['totals']) &&
    isString(value['details']['totals']['grand_total'])
  );
}

function hasAdjustmentIdentity(value: Record<string, unknown>): boolean {
  return isString(value['id']) && isString(value['transaction_id']);
}

export function isPaddleAdjustmentRow(
  value: unknown
): value is PaddleAdjustmentRow {
  return (
    isRecord(value) &&
    hasAdjustmentIdentity(value) &&
    isAdjustmentAction(value['action']) &&
    isString(value['status']) &&
    isString(value['currency_code']) &&
    isRecord(value['totals']) &&
    isString(value['totals']['total'])
  );
}

function isRefundItem(
  value: unknown
): value is RefundAdjustment['items'][number] {
  return (
    isRecord(value) &&
    isString(value['item_id']) &&
    isRecord(value['totals']) &&
    isString(value['totals']['total'])
  );
}

const isRefundItems = arrayOf(isRefundItem);

export function isRefundAdjustment(
  value: unknown
): value is RefundAdjustment & PaddleAdjustmentRow {
  return (
    isRecord(value) &&
    isRefundItems(value['items']) &&
    isPaddleAdjustmentRow(value)
  );
}

function isRefundLineItem(value: unknown): value is RefundLineItem {
  return (
    isRecord(value) &&
    isString(value['id']) &&
    isRecord(value['totals']) &&
    isString(value['totals']['total'])
  );
}

const isRefundLineItems = arrayOf(isRefundLineItem);

export function isPaddleRefundTransaction(
  value: unknown
): value is PaddleRefundTransaction {
  if (!isRecord(value) || !isString(value['id']) || !isRecord(value['details']))
    return false;
  return (
    isString(value['currency_code']) &&
    /^[A-Z]{3}$/.test(value['currency_code']) &&
    isRecord(value['details']['totals']) &&
    isString(value['details']['totals']['grand_total']) &&
    isRefundLineItems(value['details']['line_items'])
  );
}
