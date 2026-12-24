import { describe, expect, test } from 'bun:test';
import { notificationIndependenceViolations } from './notification-independence';

const PORT = `import { defineNotificationRoute } from '@platform/notification-adapter-shared/notification-route';`;

function lint(files: Record<string, readonly string[]>): readonly string[] {
  return notificationIndependenceViolations(
    Object.entries(files).map(([path, lines]) => ({
      path,
      text: lines.join('\n'),
    }))
  );
}

function adapter(...body: readonly string[]): readonly string[] {
  return [
    PORT,
    ...body,
    'export const route = defineNotificationRoute({',
    '  name: "shop", source, read, reconcile, reply: () => ({ status: 200, body: {} }),',
    '});',
  ];
}

const ADAPTER = 'product/billing/billing-server/src/shop-webhook-route.ts';

describe('a notification adapter only verifies and hands the hint to its reconcile entry point', () => {
  test('a webhook handler that writes a table is refused', () => {
    const violations = lint({
      [ADAPTER]: adapter(
        'const read = async () => {',
        '  await deps.getSqlClient().run(sql`INSERT INTO orders (id) VALUES (1)`);',
        '  return { kind: "hint", hint: {} };',
        '};'
      ),
    });
    expect(violations.some((v) => v.includes('uses getSqlClient'))).toBe(true);
    expect(violations.some((v) => v.includes('writes a table'))).toBe(true);
  });

  test('an adapter importing the database client is refused', () => {
    expect(
      lint({
        [ADAPTER]: adapter(
          "import type { SqlClient } from '@platform/sql-client-shared/interface';"
        ),
      })
    ).toEqual([
      `${ADAPTER}:2: imports @platform/sql-client-shared/interface: a notification adapter verifies and reads the hint, and only the reconcile entry point may reach the database, mutations, the outbox or publishers — notifications are hints, never the source of truth (platform/build/workspace-cli-harness/scripts/notification-independence.ts)`,
    ]);
  });

  test('an adapter importing a repository or defineMutation is refused', () => {
    const violations = lint({
      [ADAPTER]: adapter(
        "import { OrderRepository } from './order-repository';",
        "import { defineMutation } from '@platform/sync-engine-shared/define-mutation';"
      ),
    });
    expect(violations.filter((v) => v.includes(': imports '))).toHaveLength(2);
  });
});

describe('a notification adapter holds no work past its response', () => {
  test('an adapter holding a setTimeout obligation is refused', () => {
    const violations = lint({
      [ADAPTER]: adapter(
        'const read = async () => {',
        '  setTimeout(() => reconcile(hint), 60_000);',
        '  return { kind: "reply", reply: { status: 200, body: {} } };',
        '};'
      ),
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain('setTimeout defers work past the response');
  });

  test('an adapter firing and forgetting, or queueing in memory, is refused', () => {
    const violations = lint({
      [ADAPTER]: adapter(
        'const pending = [];',
        'let retries = 0;',
        'const read = async () => {',
        '  void reconcile(hint);',
        '  reconcile(hint).then(() => {});',
        '  return { kind: "reply", reply: { status: 202, body: {} } };',
        '};'
      ),
    });
    expect(violations.map((v) => v.split(': ')[0])).toEqual([
      `${ADAPTER}:2`,
      `${ADAPTER}:3`,
      `${ADAPTER}:5`,
      `${ADAPTER}:6`,
    ]);
  });

  test('an adapter that only verifies and calls reconcile passes', () => {
    expect(
      lint({
        [ADAPTER]: adapter(
          'const read = async (receipt) => ({ kind: "hint", hint: JSON.parse(receipt.rawBody) });',
          'const SEGMENTS = ["a", "b"];'
        ),
      })
    ).toEqual([]);
  });
});

describe('a provider notification is only received through the port', () => {
  test('a webhook route registered without the port is refused', () => {
    expect(
      lint({
        'product/billing/billing-server/src/shop-routes.ts': [
          "import { Hono } from 'hono';",
          'export const app = new Hono().post("/shop/webhook", async (c) => {',
          '  return c.json({ ok: true });',
          '});',
        ],
      })
    ).toEqual([
      "product/billing/billing-server/src/shop-routes.ts:2: /shop/webhook receives a provider notification outside the port: register it with defineNotificationRoute (whose handler only calls a declared reconcile entry point) or, when a person's browser carries the result, defineInteractiveReturn — notifications are hints, never the source of truth (platform/build/workspace-cli-harness/scripts/notification-independence.ts)",
    ]);
  });

  test('routes registered through the port, directly or through a sibling adapter, pass', () => {
    expect(
      lint({
        [ADAPTER]: adapter(),
        'product/billing/billing-server/src/shop-app.ts': [
          "import { Hono } from 'hono';",
          "import { defineInteractiveReturn } from '@platform/notification-adapter-shared/notification-route';",
          "import { route } from './shop-webhook-route';",
          'export const app = new Hono()',
          '  .post("/shop/webhook", route())',
          '  .on(["GET", "POST"], "/oauth/callback/:id", defineInteractiveReturn("the person sees it", handle));',
          'const header = (c) => c.req.raw.headers.get("callback");',
        ],
      })
    ).toEqual([]);
  });

  test('a factory from a module that is not an adapter does not count', () => {
    expect(
      lint({
        'product/billing/billing-server/src/shop-app.ts': [
          "import { Hono } from 'hono';",
          "import { webhook } from './shop-handlers';",
          'export const app = new Hono().post("/shop/webhook", webhook());',
        ],
      })
    ).toHaveLength(1);
  });

  test('tests and harness packages may fake a provider', () => {
    const fake = [
      "import { Hono } from 'hono';",
      'export const app = new Hono().post("/shop/webhook", (c) => c.json({}));',
    ];
    expect(
      lint({
        'product/billing/billing-server/tests/shop.test.ts': fake,
        'platform/payments/payments-harness/src/fake-shop.ts': fake,
      })
    ).toEqual([]);
  });
});

describe('a request handler leaves no obligation in memory', () => {
  test('a deferred effect or fire-and-forget promise in a route is refused', () => {
    const violations = lint({
      'product/billing/billing-server/src/shop-routes.ts': [
        "import { Hono } from 'hono';",
        'export const app = new Hono().post("/shop/order", async (c) => {',
        '  c.executionCtx.waitUntil(sendReceipt());',
        '  void chargeLater();',
        '  timers.setTimeout(() => expireOrder(), 1000);',
        '  return c.json({ ok: true });',
        '});',
      ],
    });
    expect(violations.map((v) => v.split(': ')[0])).toEqual([
      'product/billing/billing-server/src/shop-routes.ts:3',
      'product/billing/billing-server/src/shop-routes.ts:4',
      'product/billing/billing-server/src/shop-routes.ts:5',
    ]);
  });

  test('a handler taking the request context is a request handler too', () => {
    expect(
      lint({
        'product/billing/billing-server/src/shop-handler.ts': [
          "import type { Context } from 'hono';",
          'export async function handle(c: Context) {',
          '  void chargeLater();',
          '  return c.json({ ok: true });',
          '}',
        ],
      })
    ).toHaveLength(1);
  });

  test('a timeout guard the handler clears is not an obligation', () => {
    expect(
      lint({
        'product/billing/billing-server/src/health.ts': [
          "import { Hono } from 'hono';",
          'export const app = new Hono().get("/health", async (c) => {',
          '  const timer = timers.setTimeout(() => abort(), 1000);',
          '  try { return c.json(await probe()); } finally { timers.clearTimeout(timer); }',
          '});',
        ],
      })
    ).toEqual([]);
  });
});
