import { expect, test } from 'bun:test';
import { extractFromOpenSlo, extractFromWrangler } from './stored-name-config';
import { extractFromTypeScript } from './stored-name-source';
import { isExcludedValue } from './stored-name-values';
import { isSourceTsFile } from './stored-names';

const SAMPLE_TS = `
  const ROOM_NAME = 'chess-match';
  const HEALTH_TOPIC = 'health-ping';
  const METRIC_NAME = 'http.server.requests';
  const PREF_KEY = asKeyword('ui.prefs/theme');
  const INGEST_PATH = '/__metrics/ingest';

  const users = defineTable({
    name: 'users',
    columns: { id: 'text', email: 'text' },
    retiredColumns: { legacy_name: { type: 'text' } },
  });

  const ddl = sql\`CREATE TABLE IF NOT EXISTS audit_log (id TEXT)\`;
  const setup = 'create  table "event_log" (id TEXT)';

  export const matchRoom = defineRoom({ name: ROOM_NAME });
  export const topics = {
    users: { topics: (row) => [\`user:\${row.id}\`, \`\${ROOM_NAME}:\${row.id}\`] },
  } satisfies TopicMap;

  const store = base.withPrefix('bug-reports');
  const browserStore = createBrowserObjectStore({ baseDir: 'sql-notebooks' });
  const [pref] = createKvState({ key: PREF_KEY, default: 'dark' });
  const seqKey = releaseKvKey('release/data-sequence');

  export const ATTR = { USER_ID: 'user.id', ROUTE: 'http.route' } as const;
  export const MY_METRIC: MetricContract = {
    name: METRIC_NAME,
    type: 'counter',
    unit: '{req}',
    dimensions: { 'app.outcome': ['ok', 'err'] },
  };
  meter.createHistogram('rpc.latency');
  withSpan('outbox.drain', () => {});
  startSpan(\`sync.work.\${stage}\`);
  span.setAttribute('custom.attr', 1);

  export const PIPELINE_ALERTS = [
    { key: 'outbox-exhausted', severity: 'ticket' },
  ];
  const rk = ruleKey(\`failure-count:\${slo.name}:\${level}\`);

  const app = new Hono().get('/api/v1/users', handler).post('/api/v1/login', handler);
  const routes = [{ path: '/more/account', component: AccountScreen }];
  toString('prototype-method-call-must-not-crash');
`;

test('filters test files and fixtures out of TS source scanning', () => {
  expect(isSourceTsFile('product/billing/billing-shared/src/tables.ts')).toBe(
    true
  );
  expect(
    isSourceTsFile('product/billing/billing-shared/tests/tables.test.ts')
  ).toBe(false);
  expect(
    isSourceTsFile('product/billing/billing-shared/src/tables.test.tsx')
  ).toBe(false);
  expect(
    isSourceTsFile('product/billing/billing-shared/src/foo.stories.tsx')
  ).toBe(false);
  expect(
    isSourceTsFile(
      'platform/build/workspace-cli-harness/reorg/fixtures-validate/a.ts'
    )
  ).toBe(false);
  expect(isSourceTsFile('node_modules/pkg/index.ts')).toBe(false);
});

test('excludes repo paths and workspace package names from emitted values', () => {
  expect(isExcludedValue('@product/billing-shared')).toBe(true);
  expect(isExcludedValue('@pkgs/observability')).toBe(true);
  expect(isExcludedValue('product/billing/billing-shared/src/tables.ts')).toBe(
    true
  );
  expect(isExcludedValue('product/billing/billing-shared')).toBe(true);
  expect(isExcludedValue('billing_subscriptions')).toBe(false);
  expect(isExcludedValue('/api/health')).toBe(false);
});

test('extracts SQL, rooms, topics, KV, object-store, telemetry, alerts, and routes', () => {
  const extracted = extractFromTypeScript(SAMPLE_TS, 'src/sample.ts');
  const expected = [
    'table\tusers',
    'column\tusers.id',
    'column\tusers.email',
    'column\tusers.legacy_name',
    'table\taudit_log',
    'table\tevent_log',
    'room\tchess-match',
    'topic\thealth-ping',
    'topic\tuser:*',
    'topic\tchess-match:*',
    'object_store_prefix\tbug-reports',
    'object_store_prefix\tsql-notebooks',
    'kv_key\tui.prefs/theme',
    'kv_key\trelease/data-sequence',
    'attribute\tuser.id',
    'attribute\thttp.route',
    'attribute\tapp.outcome',
    'attribute\tcustom.attr',
    'metric\thttp.server.requests',
    'metric\trpc.latency',
    'span\toutbox.drain',
    'span\tsync.work.*',
    'alert\toutbox-exhausted',
    'alert\tfailure-count:*:*',
    'route\t/api/v1/users',
    'route\t/api/v1/login',
    'route\t/more/account',
    'route\t/__metrics/ingest',
  ];
  for (const item of expected) expect(extracted).toContain(item);
});

test('extracts wrangler.toml and wrangler.jsonc names', () => {
  const toml = `
name = "my-worker"
[assets]
binding = "ASSETS"
run_worker_first = ["/api/*"]
[[durable_objects.bindings]]
name = "ROOM"
class_name = "RoomServer"
[[migrations]]
tag = "v1-room"
new_sqlite_classes = ["RoomServerDurableObject"]
[[migrations]]
tag = "v2-rename"
renamed_classes = [{ from = "RoomServerDurableObject", to = "RoomServer" }]
[triggers]
crons = ["*/5 * * * *"]
`;
  expect(extractFromWrangler(toml, 'wrangler.toml')).toEqual([
    'wrangler_binding\tASSETS',
    'wrangler_binding\tROOM',
    'wrangler_class\tRoomServer',
    'wrangler_class\tRoomServerDurableObject',
    'wrangler_cron\t*/5 * * * *',
    'wrangler_migration_tag\tv1-room',
    'wrangler_migration_tag\tv2-rename',
    'wrangler_route\t/api/*',
    'wrangler_worker\tmy-worker',
  ]);

  const jsonc = `
// worker config
{
  "name": "edge-worker",
  "kv_namespaces": [{ "binding": "CACHE_KV", "id": "123", }],
}
`;
  expect(extractFromWrangler(jsonc, 'wrangler.jsonc')).toEqual([
    'wrangler_binding\tCACHE_KV',
    'wrangler_worker\tedge-worker',
  ]);
});

test('extracts SLO, SLI, and alert names from multi-document OpenSLO YAML', () => {
  const yaml = `
apiVersion: openslo/v1
kind: SLI
metadata:
  name: payment-checks-passing
---
apiVersion: openslo/v1
kind: SLO
metadata:
  name: people-can-pay
---
apiVersion: openslo/v1
kind: AlertCondition
metadata:
  name: fast-burn-1h
`;
  const extracted = extractFromOpenSlo(yaml);
  expect(extracted).toEqual([
    'alert_condition\tfast-burn-1h',
    'sli\tpayment-checks-passing',
    'slo\tpeople-can-pay',
  ]);
});
