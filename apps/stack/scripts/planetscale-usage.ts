import type { HttpFetch } from '@platform/http-client-shared/types';
import type { PlanetScaleBillingUsage } from '@product/infra-cost-shared/infra-cost-usage';
import * as z from 'zod';

const PLANETSCALE_API = 'https://api.planetscale.com/v1';
const DAY_MS = 86_400_000;
const INVOICES_PER_PAGE = 100;
const MAX_INVOICE_PAGES = 10;
const ORG_SLUG = /^[a-z0-9-]+$/;
const DECIMAL_USD = /^\d+(?:\.\d+)?$/;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const HAS_TIMEZONE = /(?:Z|[+-]\d{2}:\d{2})$/i;

const identityOrgSchema = z.object({
  external: z.object({
    planetscaleOrganization: z.string().regex(ORG_SLUG),
  }),
});

const invoicePageSchema = z.object({
  current_page: z.number().int().positive().optional(),
  next_page: z.number().int().positive().nullable().optional(),
  data: z.array(z.unknown()),
});

export type PlanetScaleInvoiceSummary = {
  readonly billingPeriodStart: string;
  readonly billingPeriodEnd: string;
  readonly totalUsd: number;
  readonly paid: boolean;
  readonly overdue: boolean;
};

type ParsedInvoice = PlanetScaleInvoiceSummary & {
  readonly periodStartMs: number;
  readonly periodEndMs: number;
};

export type PlanetScaleInvoicesReport = {
  readonly usage: PlanetScaleBillingUsage;
  readonly latestInvoice: PlanetScaleInvoiceSummary | null;
};

export type PlanetScaleInvoicesRequest = {
  readonly fetch: HttpFetch;
  readonly organization: string;
  readonly tokenId: string;
  readonly token: string;
  readonly nowMs: number;
};

function roundUsd(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function redactSecrets(
  message: string,
  secrets: readonly string[]
): string {
  let clean = message;
  for (const secret of secrets) {
    const trimmed = secret.trim();
    if (trimmed === '') continue;
    clean = clean.replaceAll(trimmed, '[REDACTED]');
    const encoded = encodeURIComponent(trimmed);
    if (encoded !== trimmed) clean = clean.replaceAll(encoded, '[REDACTED]');
  }
  return clean;
}

export function parsePlanetScaleOrganization(
  env: Readonly<Record<string, string | undefined>>
): string {
  const raw = env['PRODUCT_IDENTITY_JSON']?.trim() ?? '';
  if (raw === '')
    throw new Error('PlanetScale cost check: PRODUCT_IDENTITY_JSON is not set');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(
      'PlanetScale cost check: PRODUCT_IDENTITY_JSON is not valid JSON'
    );
  }
  const result = identityOrgSchema.safeParse(parsed);
  if (!result.success)
    throw new Error(
      'PlanetScale cost check: PRODUCT_IDENTITY_JSON lacks valid external.planetscaleOrganization'
    );
  return result.data.external.planetscaleOrganization;
}

function assertOrgAndToken(request: PlanetScaleInvoicesRequest): {
  readonly organization: string;
  readonly tokenId: string;
  readonly token: string;
} {
  const organization = request.organization.trim();
  const tokenId = request.tokenId.trim();
  const token = request.token.trim();
  if (!ORG_SLUG.test(organization))
    throw new Error(
      'PlanetScale cost check: organization slug is missing or invalid'
    );
  if (tokenId === '' || token === '')
    throw new Error(
      'PlanetScale cost check: PLANETSCALE_SERVICE_TOKEN_ID or PLANETSCALE_SERVICE_TOKEN is not set'
    );
  return { organization, tokenId, token };
}

function parseTotalCents(value: unknown, index: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new Error(
      `PlanetScale invoice[${index}] has malformed total_cents value`
    );
  return value;
}

function parseDecimalUsd(value: unknown, index: number): number {
  if (typeof value !== 'string')
    throw new Error(
      `PlanetScale invoice[${index}] has non-string total; expected decimal USD string or integer total_cents`
    );
  const trimmed = value.trim();
  if (!DECIMAL_USD.test(trimmed))
    throw new Error(`PlanetScale invoice[${index}] has malformed total value`);
  const usd = Number(trimmed);
  if (!Number.isFinite(usd) || usd < 0)
    throw new Error(`PlanetScale invoice[${index}] has invalid total amount`);
  return usd;
}

function hasField(raw: Record<string, unknown>, key: string): boolean {
  return Object.hasOwn(raw, key) && raw[key] !== undefined && raw[key] !== null;
}

function parseTotalUsd(raw: Record<string, unknown>, index: number): number {
  const hasTotal = hasField(raw, 'total');
  const hasTotalCents = hasField(raw, 'total_cents');
  if (hasTotal) {
    const usd = parseDecimalUsd(raw['total'], index);
    if (hasTotalCents) {
      const cents = parseTotalCents(raw['total_cents'], index);
      if (Math.abs(usd - cents / 100) > 0.01)
        throw new Error(
          `PlanetScale invoice[${index}] has conflicting total and total_cents`
        );
    }
    return usd;
  }
  if (hasTotalCents) return parseTotalCents(raw['total_cents'], index) / 100;
  throw new Error(
    `PlanetScale invoice[${index}] is missing total and total_cents`
  );
}

function parseDateOnlyBoundMs(
  text: string,
  label: string,
  index: number,
  kind: 'start' | 'end'
): number {
  const ms = Date.parse(`${text}T00:00:00.000Z`);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== text)
    throw new Error(`PlanetScale invoice[${index}] has invalid ${label}`);
  return kind === 'end' ? ms + DAY_MS : ms;
}

function parseTimestampBoundMs(
  text: string,
  label: string,
  index: number
): number {
  if (!HAS_TIMEZONE.test(text))
    throw new Error(`PlanetScale invoice[${index}] ${label} lacks timezone`);
  const ms = Date.parse(text);
  if (!Number.isFinite(ms))
    throw new Error(`PlanetScale invoice[${index}] has invalid ${label}`);
  return ms;
}

function parsePeriodBoundMs(
  raw: unknown,
  label: string,
  index: number,
  kind: 'start' | 'end'
): { readonly text: string; readonly ms: number } {
  if (typeof raw !== 'string')
    throw new Error(`PlanetScale invoice[${index}] is missing ${label}`);
  const text = raw.trim();
  if (text === '')
    throw new Error(`PlanetScale invoice[${index}] has empty ${label}`);
  const ms = DATE_ONLY.test(text)
    ? parseDateOnlyBoundMs(text, label, index, kind)
    : parseTimestampBoundMs(text, label, index);
  return { text, ms };
}

function parseBooleanField(
  raw: Record<string, unknown>,
  field: 'paid' | 'overdue',
  index: number
): boolean {
  const value = raw[field];
  if (typeof value !== 'boolean')
    throw new Error(`PlanetScale invoice[${index}] has non-boolean ${field}`);
  return value;
}

function parseInvoice(raw: unknown, index: number): ParsedInvoice {
  if (!isPlainRecord(raw))
    throw new Error(`PlanetScale invoice[${index}] is not an object`);
  const start = parsePeriodBoundMs(
    raw['billing_period_start'],
    'billing_period_start',
    index,
    'start'
  );
  const end = parsePeriodBoundMs(
    raw['billing_period_end'],
    'billing_period_end',
    index,
    'end'
  );
  if (end.ms <= start.ms)
    throw new Error(
      `PlanetScale invoice[${index}] billing_period_end must follow billing_period_start`
    );
  return {
    billingPeriodStart: start.text,
    billingPeriodEnd: end.text,
    periodStartMs: start.ms,
    periodEndMs: end.ms,
    totalUsd: parseTotalUsd(raw, index),
    paid: parseBooleanField(raw, 'paid', index),
    overdue: parseBooleanField(raw, 'overdue', index),
  };
}

function toSummary(invoice: ParsedInvoice): PlanetScaleInvoiceSummary {
  return {
    billingPeriodStart: invoice.billingPeriodStart,
    billingPeriodEnd: invoice.billingPeriodEnd,
    totalUsd: invoice.totalUsd,
    paid: invoice.paid,
    overdue: invoice.overdue,
  };
}

function isNewerInvoice(
  candidate: ParsedInvoice,
  current: ParsedInvoice | null
): boolean {
  if (current === null) return true;
  if (candidate.periodEndMs !== current.periodEndMs)
    return candidate.periodEndMs > current.periodEndMs;
  return candidate.periodStartMs > current.periodStartMs;
}

export function summarizePlanetScaleInvoices(
  invoices: readonly ParsedInvoice[],
  nowMs: number
): PlanetScaleInvoicesReport {
  let currentPeriodSpendUsd = 0;
  let unpaidSpendUsd = 0;
  let overdueInvoiceCount = 0;
  let latest: ParsedInvoice | null = null;
  for (const invoice of invoices) {
    if (invoice.periodStartMs <= nowMs && nowMs < invoice.periodEndMs)
      currentPeriodSpendUsd += invoice.totalUsd;
    if (!invoice.paid) unpaidSpendUsd += invoice.totalUsd;
    if (invoice.overdue) overdueInvoiceCount += 1;
    if (isNewerInvoice(invoice, latest)) latest = invoice;
  }
  return {
    usage: {
      currentPeriodSpendUsd: roundUsd(currentPeriodSpendUsd),
      unpaidSpendUsd: roundUsd(unpaidSpendUsd),
      overdueInvoiceCount,
      invoiceCount: invoices.length,
    },
    latestInvoice: latest === null ? null : toSummary(latest),
  };
}

export function parsePlanetScaleInvoicesPage(
  json: unknown,
  expectedPage: number
): {
  readonly invoices: readonly ParsedInvoice[];
  readonly nextPage: number | null;
} {
  const result = invoicePageSchema.safeParse(json);
  if (!result.success)
    throw new Error('PlanetScale invoices response has unexpected shape');
  const page = result.data;
  if (page.current_page !== undefined && page.current_page !== expectedPage)
    throw new Error(
      `PlanetScale invoices response returned page ${String(page.current_page)} instead of ${String(expectedPage)}`
    );
  const nextPage = page.next_page ?? null;
  if (nextPage !== null && nextPage <= expectedPage)
    throw new Error(
      `PlanetScale invoices response returned non-advancing next_page ${String(nextPage)}`
    );
  return {
    invoices: page.data.map((item, idx) => parseInvoice(item, idx)),
    nextPage,
  };
}

export function parsePlanetScaleInvoices(
  json: unknown,
  nowMs: number
): PlanetScaleInvoicesReport {
  const { invoices } = parsePlanetScaleInvoicesPage(json, 1);
  return summarizePlanetScaleInvoices(invoices, nowMs);
}

async function fetchInvoicePage(input: {
  readonly fetch: HttpFetch;
  readonly organization: string;
  readonly tokenId: string;
  readonly token: string;
  readonly page: number;
}): Promise<unknown> {
  const query = new URLSearchParams({
    page: String(input.page),
    per_page: String(INVOICES_PER_PAGE),
  });
  const url = `${PLANETSCALE_API}/organizations/${encodeURIComponent(input.organization)}/invoices?${query.toString()}`;
  const response = await input.fetch(url, {
    headers: {
      Authorization: `${input.tokenId}:${input.token}`,
      Accept: 'application/json',
    },
  });
  if (!response.ok)
    throw new Error(
      `PlanetScale invoices unavailable: HTTP ${String(response.status)}`
    );
  const text = await response.text();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error('PlanetScale invoices response is not valid JSON');
  }
}

export async function readPlanetScaleInvoicesReport(
  request: PlanetScaleInvoicesRequest
): Promise<PlanetScaleInvoicesReport> {
  const { organization, tokenId, token } = assertOrgAndToken(request);
  const secrets = [tokenId, token, `${tokenId}:${token}`];
  try {
    const allInvoices: ParsedInvoice[] = [];
    let page = 1;
    for (let fetched = 0; fetched < MAX_INVOICE_PAGES; fetched += 1) {
      const json = await fetchInvoicePage({
        fetch: request.fetch,
        organization,
        tokenId,
        token,
        page,
      });
      const parsed = parsePlanetScaleInvoicesPage(json, page);
      allInvoices.push(...parsed.invoices);
      if (parsed.nextPage === null)
        return summarizePlanetScaleInvoices(allInvoices, request.nowMs);
      page = parsed.nextPage;
    }
    throw new Error(
      `PlanetScale invoices exceeded ${String(MAX_INVOICE_PAGES)}-page limit`
    );
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    throw new Error(redactSecrets(message, secrets));
  }
}
