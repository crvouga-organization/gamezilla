import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const MODULE = readFileSync(
  join(import.meta.dir, '../tofu/modules/synthetic-monitoring/main.tf'),
  'utf8'
);

function checkBlock(name: string): string {
  const start = MODULE.indexOf(`"\${env}-${name}" = {`);
  if (start < 0) throw new Error(`no ${name} check in the module`);
  return MODULE.slice(start, MODULE.indexOf('\n      }', start));
}

test.each(['app-shell', 'api-ready'])(
  'the %s check runs every interval from one probe, so every minute holds a run',
  (name) => {
    const block = checkBlock(name);
    expect(block).toMatch(
      /every\s+= min\(file\.synthetic_monitoring\.every_seconds, local\.longest_every_seconds\)/
    );
    expect(block).toMatch(/probes = \[var\.probes\[[^\]]+\]\]/);
  }
);

test('the opening checks do not share a probe, so a minute keeps a run of each when one location is slow', () => {
  const shell = checkBlock('app-shell').match(/probes = \[(.+)\]\s*\n/)?.[1];
  const api = checkBlock('api-ready').match(/probes = \[(.+)\]\s*\n/)?.[1];
  expect(shell).toBe('var.probes[0]');
  expect(api).toBe('var.probes[1 % local.probes]');
});
