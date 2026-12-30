import { billingFailureIn } from './billing-request-error';

export type OpenCheckoutDeps = {
  readonly start: () => Promise<string>;
  readonly open: (url: string) => Promise<void>;
  readonly refresh: () => void;
};

export async function openCheckout(deps: OpenCheckoutDeps): Promise<void> {
  try {
    await deps.open(await deps.start());
  } catch (error) {
    if (billingFailureIn(error) === 'has_subscription') deps.refresh();
    throw error;
  }
}
