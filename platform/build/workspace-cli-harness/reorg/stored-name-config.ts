import { parseAllDocuments } from 'yaml';
import {
  jsonArrayField,
  jsonField,
  jsonRecordField,
  jsonString,
} from '../scripts/json-fields';
import { addName, sortedNames } from './stored-name-values';

const OPENSLO_KINDS: ReadonlyMap<string, string> = new Map([
  ['SLO', 'slo'],
  ['SLI', 'sli'],
  ['AlertCondition', 'alert_condition'],
  ['AlertPolicy', 'alert_policy'],
  ['AlertNotificationTarget', 'alert_target'],
]);
const BINDING_LISTS = [
  'kv_namespaces',
  'r2_buckets',
  'd1_databases',
  'hyperdrive',
  'services',
  'analytics_engine_datasets',
  'vectorize',
];

function items(value: unknown, key: string): readonly unknown[] {
  return jsonArrayField(value, key) ?? [];
}

function text(value: unknown, key: string): string | undefined {
  return jsonString(jsonField(value, key));
}

function readBindings(root: unknown, out: Set<string>): void {
  const assets = jsonRecordField(root, 'assets');
  for (const route of items(assets, 'run_worker_first'))
    addName(out, 'wrangler_route', jsonString(route));
  const objects = jsonRecordField(root, 'durable_objects');
  for (const item of items(objects, 'bindings')) {
    addName(out, 'wrangler_binding', text(item, 'name'));
    addName(out, 'wrangler_class', text(item, 'class_name'));
  }
  const bound = [
    assets,
    jsonField(root, 'ai'),
    jsonField(root, 'browser'),
    ...BINDING_LISTS.flatMap((key) => items(root, key)),
    ...items(jsonField(root, 'queues'), 'producers'),
  ];
  for (const item of bound)
    addName(out, 'wrangler_binding', text(item, 'binding'));
}

function readMigrations(root: unknown, out: Set<string>): void {
  for (const migration of items(root, 'migrations')) {
    addName(out, 'wrangler_migration_tag', text(migration, 'tag'));
    const renamed = items(migration, 'renamed_classes');
    const classes = [
      ...items(migration, 'new_classes'),
      ...items(migration, 'new_sqlite_classes'),
      ...items(migration, 'deleted_classes'),
      ...renamed.flatMap((item) => [text(item, 'from'), text(item, 'to')]),
    ];
    for (const name of classes)
      addName(out, 'wrangler_class', jsonString(name));
  }
}

function parseJsonc(content: string): unknown {
  const plain = content
    .replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (match) =>
      match.startsWith('"') ? match : ''
    )
    .replace(/,\s*([}\]])/g, '$1');
  return JSON.parse(plain);
}

export function extractFromWrangler(
  content: string,
  fileHint = 'wrangler.toml'
): readonly string[] {
  const root: unknown = fileHint.endsWith('.jsonc')
    ? parseJsonc(content)
    : Bun.TOML.parse(content);
  const out = new Set<string>();
  addName(out, 'wrangler_worker', text(root, 'name'));
  readBindings(root, out);
  readMigrations(root, out);
  for (const cron of items(jsonField(root, 'triggers'), 'crons'))
    addName(out, 'wrangler_cron', jsonString(cron));
  for (const route of items(root, 'routes'))
    addName(out, 'wrangler_route', text(route, 'pattern') ?? jsonString(route));
  addName(out, 'wrangler_route', text(root, 'route'));
  return sortedNames(out);
}

export function extractFromOpenSlo(content: string): readonly string[] {
  const out = new Set<string>();
  for (const document of parseAllDocuments(content)) {
    const value: unknown = document.toJSON();
    const kind = OPENSLO_KINDS.get(text(value, 'kind') ?? '');
    if (kind) addName(out, kind, text(jsonField(value, 'metadata'), 'name'));
  }
  return sortedNames(out);
}
