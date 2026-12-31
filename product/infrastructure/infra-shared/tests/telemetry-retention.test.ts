import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { evaluate } from '@product/infra-shared/hcl-eval';
import { parseConfig } from '@product/infra-shared/hcl-parse';
import { sourceFiles } from '@product/infra-shared/infra-source';

const TOFU = join(import.meta.dirname, '../tofu');
const read = (path: string) => readFileSync(join(TOFU, path), 'utf8');

function lifecycleRules(telemetry: string): unknown[] {
  const lifecycle = present(
    parseConfig(read('modules/object-store/main.tf')).blocks.find(
      (block) => block.labels[0] === 'cloudflare_r2_bucket_lifecycle'
    ),
    'object store lifecycle'
  );
  const rules = evaluate(
    present(lifecycle.body.attributes.get('rules'), 'lifecycle rules'),
    {
      names: {
        var: {
          release_archive_prefix: 'p/release-assets/',
          sync_blobs_prefix: 'p/sync-blobs/',
          telemetry_archive_prefix: telemetry,
        },
      },
      files: sourceFiles(new Map()),
    }
  );
  if (!Array.isArray(rules)) throw new Error('lifecycle rules are not a list');
  return rules;
}

function expiringPrefixes(telemetry: string): Record<string, number> {
  const rules = lifecycleRules(telemetry);
  const expiring: Record<string, number> = {};
  for (const rule of rules) {
    const found = JSON.stringify(rule).match(
      /"prefix":"([^"]*)".*"delete_objects_transition":\{"condition":\{"type":"Age","max_age":(\d+)\}/
    );
    if (found?.[1] !== undefined)
      expiring[found[1]] = Number(found[2]) / 86_400;
  }
  return expiring;
}

test('each telemetry signal expires on its own schedule; only release assets and sync blobs also expire', () => {
  expect(expiringPrefixes('p/telemetry/prd/')).toEqual({
    'p/release-assets/': 21,
    'p/sync-blobs/': 30,
    'p/telemetry/prd/traces/': 14,
    'p/telemetry/prd/logs/': 14,
    'p/telemetry/prd/metrics/': 7,
    'p/telemetry/prd/metrics-hourly/': 400,
  });
});

test('the foundation archives telemetry under the environment the OTel resource names', () => {
  const foundation = read('stacks/foundation/main.tf');
  expect(foundation).toContain(
    'sync_blobs_prefix        = "${var.project}/sync-blobs/"'
  );
  expect(foundation).toContain(
    'telemetry_archive_prefix = "${var.project}/telemetry/${var.env}/"'
  );
  expect(read('envs/prd.tfvars.json')).toContain('"env": "prd"');
});

test('lifecycle rules are declared sorted by id, the order Cloudflare returns them in', () => {
  const ids = lifecycleRules('p/telemetry/prd/').map(
    (rule) => JSON.stringify(rule).match(/"id":"([^"]*)"/)?.[1]
  );
  expect(ids).toEqual([...ids].sort());
});
