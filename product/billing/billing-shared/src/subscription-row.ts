export type SubscriptionRow = {
  readonly provider?: string | null | undefined;
  readonly status: string | null;
  readonly price_key: string | null;
  readonly currency?: string | null | undefined;
  readonly unit_amount_minor?: number | string | null | undefined;
  readonly price_version?: string | null | undefined;
  readonly provider_price_id?: string | null | undefined;
  readonly current_period_end: string | null;
  readonly cancel_at_period_end: number | boolean | null;
  readonly credit_cents?: number | string | null;
  readonly disputed_at?: string | null | undefined;
  readonly confirmed_at: string | null;
};
