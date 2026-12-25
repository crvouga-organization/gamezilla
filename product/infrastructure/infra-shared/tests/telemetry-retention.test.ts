import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { evaluate } from '@libs/infra-shared-ts/hcl-eval';
import { parseConfig } from '@libs/infra-shared-ts/hcl-parse';
import { sourceFiles } from '@libs/infra-shared-ts/infra-source';
import { present } from '@pkgs/assert-root-shared-ts/present';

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

test('each telemetry signal expires on its own schedule; nothing else but release assets expires', () => {
  expect(expiringPrefixes('p/telemetry/prd/')).toEqual({
    'p/release-assets/': 21,
    'p/telemetry/prd/traces/': 14,
    'p/telemetry/prd/logs/': 14,
    'p/telemetry/prd/metrics/': 7,
    'p/telemetry/prd/metrics-hourly/': 400,
  });
});

test('the foundation archives telemetry under the environment the OTel resource names', () => {
  expect(read('stacks/foundation/main.tf')).toContain(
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
