import type { Logger } from '@platform/logger-shared/logger';
import type { SubscriptionOffer } from './offer';
import type { SubscriptionBilling } from './subscription';

export type SubscriptionProviderFetch = (
  input: RequestInfo | URL,
  init?: RequestInit
) => Promise<Response>;

export type SubscriptionProviderSecretDef = {
  readonly name: string;
  readonly hint: string;
  readonly optional: true;
  readonly pushToApiWorker: boolean;
  validate(input: {
    readonly secretValue: string;
    readonly fetch: SubscriptionProviderFetch;
  }): Promise<void>;
};

export type SubscriptionProviderEnv = {
  readonly readSecret: (name: string) => Promise<string | null>;
  readonly offer: SubscriptionOffer;
  readonly now: () => number;
  readonly fetch: SubscriptionProviderFetch;
};

export type SubscriptionProviderModule = {
  readonly provider: string;
  readonly mode?: 'live' | 'test';
  readonly secrets: readonly SubscriptionProviderSecretDef[];
  create(env: SubscriptionProviderEnv): Promise<SubscriptionBilling | null>;
  reconcile?(
    env: SubscriptionProviderEnv & {
      readonly callbackUrl: string;
      readonly log: Logger;
    }
  ): Promise<Readonly<Record<string, unknown>> | null>;
};
