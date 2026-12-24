import type Stripe from 'stripe';
import { asRecord, readNumber } from './stripe-subscription-fields';

const PAYMENTS_PER_INVOICE = 10;
const INVOICES_LOOKED_AT = 10;

async function paymentIntentsOf(
  stripe: Stripe,
  invoice: string
): Promise<readonly (string | null)[]> {
  const payments = await stripe.invoicePayments.list({
    invoice,
    limit: PAYMENTS_PER_INVOICE,
  });
  return payments.data
    .filter(
      ({ status, amount_paid: paid, payment }) =>
        status === 'paid' &&
        paid !== null &&
        paid > 0 &&
        payment.type === 'payment_intent'
    )
    .map(({ payment: { payment_intent: intent } }) =>
      typeof intent === 'string' ? intent : (intent?.id ?? null)
    );
}

async function newestPaidInvoice(
  stripe: Stripe,
  subscription: string
): Promise<string | null> {
  const invoices = await stripe.invoices.list({
    subscription,
    status: 'paid',
    limit: INVOICES_LOOKED_AT,
  });
  return invoices.data.find(({ amount_paid: paid }) => paid > 0)?.id ?? null;
}

async function isRefunded(stripe: Stripe, intent: string): Promise<boolean> {
  const { latest_charge: latest } = await stripe.paymentIntents.retrieve(
    intent,
    { expand: ['latest_charge'] }
  );
  const charge = asRecord(latest);
  const amount = readNumber(charge, 'amount');
  const refunded = readNumber(charge, 'amount_refunded');
  return amount !== null && refunded !== null && refunded >= amount;
}

export async function lastPaymentRefunded(
  stripe: Stripe,
  subscription: string,
  latestInvoice: string
): Promise<boolean> {
  let intents = await paymentIntentsOf(stripe, latestInvoice);
  if (intents.length === 0) {
    const paid = await newestPaidInvoice(stripe, subscription);
    if (paid === null) return false;
    intents = await paymentIntentsOf(stripe, paid);
  }
  for (const intent of intents)
    if (intent === null || !(await isRefunded(stripe, intent))) return false;
  return intents.length > 0;
}
