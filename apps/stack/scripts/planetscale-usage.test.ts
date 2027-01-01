import { expect, test } from 'bun:test';
import { judgePlanetScaleCost } from '@product/infra-cost-shared/infra-cost-usage';
import {
  parsePlanetScaleInvoices,
  parsePlanetScaleOrganization,
  readPlanetScaleInvoicesReport,
  redactSecrets,
} from './planetscale-usage';

const NOW_MS = Date.UTC(2026, 11, 21, 6, 10, 0);
const TOKEN_ID = 'pscale_tkn_id_secret';
const TOKEN = 'pscale_tkn_value_secret';

function page(
  data: readonly unknown[],
  extras: Readonly<Record<string, unknown>> = {}
) {
  return {
    type: 'list',
    current_page: 1,
    per_page: 100,
    next_page: null,
    next_page_url: null,
    prev_page: null,
    prev_page_url: null,
    data,
    ...extras,
  };
}

function invoice(overrides: Readonly<Record<string, unknown>> = {}) {
  return {
    id: 'inv-secret-id-123',
    customer_email: 'billing@example.com',
    billing_period_start: '2026-12-01T00:00:00Z',
    billing_period_end: '2027-01-01T00:00:00Z',
    total: '5.00',
    paid: false,
    overdue: false,
    ...overrides,
  };
}

test('empty invoice list reports zero spend and passes budget check', () => {
  const report = parsePlanetScaleInvoices(page([]), NOW_MS);
  expect(report).toEqual({
    usage: {
      currentPeriodSpendUsd: 0,
      unpaidSpendUsd: 0,
      overdueInvoiceCount: 0,
      invoiceCount: 0,
    },
    latestInvoice: null,
  });
  expect(judgePlanetScaleCost(report.usage).passed).toBe(true);
});

test('pending invoice below limit parses decimal USD string without PII', () => {
  const report = parsePlanetScaleInvoices(
    page([invoice({ total: '12.34', paid: false, overdue: false })]),
    NOW_MS
  );
  expect(report).toEqual({
    usage: {
      currentPeriodSpendUsd: 12.34,
      unpaidSpendUsd: 12.34,
      overdueInvoiceCount: 0,
      invoiceCount: 1,
    },
    latestInvoice: {
      billingPeriodStart: '2026-12-01T00:00:00Z',
      billingPeriodEnd: '2027-01-01T00:00:00Z',
      totalUsd: 12.34,
      paid: false,
      overdue: false,
    },
  });
  expect(JSON.stringify(report)).not.toContain('inv-secret-id-123');
  expect(JSON.stringify(report)).not.toContain('billing@example.com');
  expect(judgePlanetScaleCost(report.usage).passed).toBe(true);
});

test('total_cents integer invoices and date-only periods parse accurately', () => {
  const report = parsePlanetScaleInvoices(
    page([
      {
        billing_period_start: '2026-12-01',
        billing_period_end: '2026-12-31',
        total_cents: 1250,
        paid: false,
        overdue: false,
      },
    ]),
    Date.UTC(2026, 11, 31, 23, 59, 0)
  );
  expect(report.usage.currentPeriodSpendUsd).toBe(12.5);
  expect(report.usage.unpaidSpendUsd).toBe(12.5);
  expect(judgePlanetScaleCost(report.usage).passed).toBe(true);
});

test('historical paid invoices are excluded from current-period spend', () => {
  const report = parsePlanetScaleInvoices(
    page([
      invoice({
        billing_period_start: '2026-10-01T00:00:00Z',
        billing_period_end: '2026-11-01T00:00:00Z',
        total: '45.00',
        paid: true,
      }),
      invoice({
        billing_period_start: '2026-11-01T00:00:00Z',
        billing_period_end: '2026-12-01T00:00:00Z',
        total: '45.00',
        paid: true,
      }),
    ]),
    NOW_MS
  );
  expect(report.usage).toEqual({
    currentPeriodSpendUsd: 0,
    unpaidSpendUsd: 0,
    overdueInvoiceCount: 0,
    invoiceCount: 2,
  });
  expect(report.latestInvoice?.billingPeriodStart).toBe('2026-11-01T00:00:00Z');
  expect(judgePlanetScaleCost(report.usage).passed).toBe(true);
});

test('over-limit active, unpaid closed, and overdue invoices fail closed', () => {
  const overLimit = parsePlanetScaleInvoices(
    page([invoice({ total: '50.01', paid: true })]),
    NOW_MS
  );
  expect(judgePlanetScaleCost(overLimit.usage).passed).toBe(false);

  const unpaidClosed = parsePlanetScaleInvoices(
    page([
      invoice({
        billing_period_start: '2026-11-01T00:00:00Z',
        billing_period_end: '2026-12-01T00:00:00Z',
        total: '75.00',
        paid: false,
        overdue: false,
      }),
    ]),
    NOW_MS
  );
  expect(unpaidClosed.usage.currentPeriodSpendUsd).toBe(0);
  expect(unpaidClosed.usage.unpaidSpendUsd).toBe(75);
  expect(judgePlanetScaleCost(unpaidClosed.usage).passed).toBe(false);

  const overdue = parsePlanetScaleInvoices(
    page([invoice({ total: '5.00', paid: false, overdue: true })]),
    NOW_MS
  );
  expect(overdue.usage.overdueInvoiceCount).toBe(1);
  expect(judgePlanetScaleCost(overdue.usage).passed).toBe(false);
});

test('malformed or ambiguous invoice entries fail closed', () => {
  const badCases: readonly [string, unknown][] = [
    ['unexpected envelope', { items: [] }],
    ['non-object entry', page(['oops'])],
    ['numeric total', page([invoice({ total: 500 })])],
    ['negative total string', page([invoice({ total: '-5.00' })])],
    ['currency symbol total', page([invoice({ total: '$5.00' })])],
    ['alpha total string', page([invoice({ total: 'abc' })])],
    [
      'missing total fields',
      page([
        {
          billing_period_start: '2026-12-01T00:00:00Z',
          billing_period_end: '2027-01-01T00:00:00Z',
          paid: false,
          overdue: false,
        },
      ]),
    ],
    [
      'non-integer total_cents',
      page([invoice({ total: undefined, total_cents: 12.5 })]),
    ],
    [
      'negative total_cents',
      page([invoice({ total: undefined, total_cents: -1 })]),
    ],
    [
      'conflicting total and total_cents',
      page([invoice({ total_cents: 900 })]),
    ],
    ['non-boolean paid', page([invoice({ paid: 'false' })])],
    ['non-boolean overdue', page([invoice({ overdue: 0 })])],
    [
      'invalid calendar date',
      page([invoice({ billing_period_start: '2026-02-31' })]),
    ],
    [
      'end before start',
      page([
        invoice({
          billing_period_start: '2027-01-01T00:00:00Z',
          billing_period_end: '2026-12-01T00:00:00Z',
        }),
      ]),
    ],
    [
      'missing timezone',
      page([invoice({ billing_period_start: '2026-12-01T00:00:00' })]),
    ],
    ['non-advancing next_page', page([], { current_page: 1, next_page: 1 })],
    ['mismatched current_page', page([], { current_page: 2 })],
  ];
  for (const [label, payload] of badCases) {
    expect(() => parsePlanetScaleInvoices(payload, NOW_MS), label).toThrow();
  }
});

test('readPlanetScaleInvoicesReport queries exact endpoint, auth header, and paginates', async () => {
  const seen: { url: string; auth: string | null; accept: string | null }[] =
    [];
  const pages = [
    page(
      [
        invoice({
          billing_period_start: '2026-11-01T00:00:00Z',
          billing_period_end: '2026-12-01T00:00:00Z',
          total: '5.00',
          paid: true,
        }),
      ],
      { current_page: 1, next_page: 2 }
    ),
    page([invoice({ total: '7.25', paid: false })], {
      current_page: 2,
      next_page: null,
    }),
  ];
  const report = await readPlanetScaleInvoicesReport({
    organization: 'my-org',
    tokenId: TOKEN_ID,
    token: TOKEN,
    nowMs: NOW_MS,
    fetch: async (url, init) => {
      const headers = new Headers(init?.headers);
      seen.push({
        url: String(url),
        auth: headers.get('authorization'),
        accept: headers.get('accept'),
      });
      return Response.json(pages.shift());
    },
  });
  expect(seen).toEqual([
    {
      url: 'https://api.planetscale.com/v1/organizations/my-org/invoices?page=1&per_page=100',
      auth: `${TOKEN_ID}:${TOKEN}`,
      accept: 'application/json',
    },
    {
      url: 'https://api.planetscale.com/v1/organizations/my-org/invoices?page=2&per_page=100',
      auth: `${TOKEN_ID}:${TOKEN}`,
      accept: 'application/json',
    },
  ]);
  expect(report.usage).toEqual({
    currentPeriodSpendUsd: 7.25,
    unpaidSpendUsd: 7.25,
    overdueInvoiceCount: 0,
    invoiceCount: 2,
  });
});

test('readPlanetScaleInvoicesReport fails closed on HTTP error, bad JSON, pagination cap, and redacts secrets', async () => {
  await expect(
    readPlanetScaleInvoicesReport({
      organization: 'my-org',
      tokenId: TOKEN_ID,
      token: TOKEN,
      nowMs: NOW_MS,
      fetch: async () =>
        new Response(`unauthorized ${TOKEN_ID}:${TOKEN}`, { status: 401 }),
    })
  ).rejects.toThrow('HTTP 401');

  await expect(
    readPlanetScaleInvoicesReport({
      organization: 'my-org',
      tokenId: TOKEN_ID,
      token: TOKEN,
      nowMs: NOW_MS,
      fetch: async () => new Response('{not-json', { status: 200 }),
    })
  ).rejects.toThrow('not valid JSON');

  let thrownMessage = '';
  try {
    await readPlanetScaleInvoicesReport({
      organization: 'my-org',
      tokenId: TOKEN_ID,
      token: TOKEN,
      nowMs: NOW_MS,
      fetch: async () => {
        throw new Error(`boom with ${TOKEN_ID}:${TOKEN}`);
      },
    });
  } catch (cause) {
    thrownMessage = cause instanceof Error ? cause.message : String(cause);
  }
  expect(thrownMessage).toContain('[REDACTED]');
  expect(thrownMessage).not.toContain(TOKEN_ID);
  expect(thrownMessage).not.toContain(TOKEN);

  let pageNumber = 0;
  await expect(
    readPlanetScaleInvoicesReport({
      organization: 'my-org',
      tokenId: TOKEN_ID,
      token: TOKEN,
      nowMs: NOW_MS,
      fetch: async () => {
        pageNumber += 1;
        return Response.json(
          page([], { current_page: pageNumber, next_page: pageNumber + 1 })
        );
      },
    })
  ).rejects.toThrow('10-page limit');
});

test('missing or invalid org, credentials, and PRODUCT_IDENTITY_JSON fail closed', async () => {
  expect(() => parsePlanetScaleOrganization({})).toThrow(
    'PRODUCT_IDENTITY_JSON is not set'
  );
  expect(() =>
    parsePlanetScaleOrganization({ PRODUCT_IDENTITY_JSON: '{bad' })
  ).toThrow('not valid JSON');
  expect(() =>
    parsePlanetScaleOrganization({
      PRODUCT_IDENTITY_JSON: JSON.stringify({
        external: { planetscaleOrganization: 'bad/org!' },
      }),
    })
  ).toThrow('external.planetscaleOrganization');
  expect(
    parsePlanetScaleOrganization({
      PRODUCT_IDENTITY_JSON: JSON.stringify({
        external: { planetscaleOrganization: 'my-org-1' },
      }),
    })
  ).toBe('my-org-1');

  const okFetch = async () => Response.json(page([]));
  await expect(
    readPlanetScaleInvoicesReport({
      organization: '',
      tokenId: TOKEN_ID,
      token: TOKEN,
      nowMs: NOW_MS,
      fetch: okFetch,
    })
  ).rejects.toThrow('organization slug');
  await expect(
    readPlanetScaleInvoicesReport({
      organization: 'my-org',
      tokenId: '',
      token: TOKEN,
      nowMs: NOW_MS,
      fetch: okFetch,
    })
  ).rejects.toThrow('PLANETSCALE_SERVICE_TOKEN_ID');
  expect(redactSecrets(`hdr=${TOKEN_ID}:${TOKEN}`, [TOKEN_ID, TOKEN])).toBe(
    'hdr=[REDACTED]:[REDACTED]'
  );
});
