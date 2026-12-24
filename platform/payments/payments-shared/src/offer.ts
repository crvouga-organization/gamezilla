export type CancellationReason =
  | 'too_expensive'
  | 'missing_features'
  | 'switched_service'
  | 'unused'
  | 'customer_service'
  | 'too_complex'
  | 'low_quality'
  | 'other';

export type TaxBehavior = 'exclusive' | 'inclusive' | 'unspecified';

export type PriceMigrationPolicy = 'keep_existing' | 'migrate_with_notice';

export type OfferPriceSpec = {
  readonly key: string;
  readonly catalogPriceId: string;
  readonly unitAmount: number;
  readonly currency: string;
  readonly interval: 'month' | 'year';
  readonly trialPeriodDays?: number;
  readonly version?: string;
  readonly effectiveFrom?: string;
  readonly legacyCatalogPriceIds?: readonly string[];
  readonly taxBehavior?: TaxBehavior;
  readonly migrationPolicy?: PriceMigrationPolicy;
  readonly currencyOptions: Readonly<
    Record<string, { readonly unitAmount: number }>
  >;
};

export type PlusMembershipOffer = {
  readonly product: {
    readonly catalogProductId: string;
    readonly name: string;
    readonly description: string;
  };
  readonly prices: Readonly<Record<string, OfferPriceSpec>>;
  readonly defaultPriceKey: string;
  readonly switchablePriceKeys: readonly string[];
  readonly portal: {
    readonly defaultReturnUrlPath: string;
    readonly businessProfileHeadline: string;
    readonly cancellationReasons: readonly CancellationReason[];
  };
  readonly callbackPath: string;
  readonly callbackDescription: string;
};
