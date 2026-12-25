import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import {
  specInputProblems,
  writeSpecInputs,
} from '@product/test-world-harness/spec-inputs';

function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), 'spec-inputs-'));
  for (const dir of ['product/play/example', 'specs/example'])
    mkdirSync(join(root, dir), { recursive: true });
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ workspaces: ['product/*/*'] })
  );
  writeFileSync(
    join(root, 'product/play/example/package.json'),
    JSON.stringify({
      name: '@product/example',
      specDomains: ['example'],
      specParts: 8,
    })
  );
  for (const name of ['first', 'second'])
    writeFileSync(
      join(root, `specs/example/${name}.feature`),
      `Feature: ${name}\n  Scenario: initial\n    Given a person\n`
    );
  return root;
}

function fingerprints(root: string): string[] {
  return Array.from({ length: 8 }, (_, i) =>
    readFileSync(
      join(root, `product/play/example/.cache/spec-inputs/part-${i}.json`),
      'utf8'
    )
  );
}

function unitPathsOf(fingerprint: string): string[] {
  const parsed: unknown = JSON.parse(fingerprint);
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    !('units' in parsed) ||
    !Array.isArray(parsed.units)
  )
    throw new Error(`spec input fingerprint has no units: ${fingerprint}`);
  const paths: string[] = [];
  for (const unit of parsed.units) {
    if (
      typeof unit !== 'object' ||
      unit === null ||
      !('path' in unit) ||
      typeof unit.path !== 'string'
    )
      throw new Error('spec input fingerprint unit has no path');
    paths.push(unit.path);
  }
  return paths;
}

// regression: ci-spec-edit-invalidates-unrelated-parts
test('an edit invalidates its owned part while unrelated spec verdicts remain reusable', () => {
  const root = fixture();
  try {
    writeSpecInputs(root);
    expect(specInputProblems(join(root, 'product/play/example'), root)).toEqual(
      []
    );
    const before = fingerprints(root);
    writeFileSync(
      join(root, 'specs/example/first.feature'),
      'Feature: first\n  Scenario: changed\n    Given another person\n'
    );
    expect(
      specInputProblems(join(root, 'product/play/example'), root)
    ).toHaveLength(1);
    writeSpecInputs(root);
    const after = fingerprints(root);
    expect(after.filter((value, i) => value !== before[i])).toHaveLength(1);
    const affected = after.findIndex((value, i) => value !== before[i]);
    expect(
      unitPathsOf(after[affected] ?? '').some((path) =>
        path.endsWith('first.feature')
      )
    ).toBe(true);
    writeSpecInputs(root);
    expect(fingerprints(root)).toEqual(after);
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
});

// regression: ci-model-import-missing-from-spec-inputs
test('an imported model edit invalidates every part that consumes the model', () => {
  const root = fixture();
  try {
    const dir = join(root, 'specs/example');
    writeFileSync(join(dir, 'events.qnt'), 'module events { val amount = 1 }');
    writeFileSync(
      join(dir, 'model.qnt'),
      'module model { import events.* from "./events" }'
    );
    writeSpecInputs(root);
    const before = fingerprints(root);
    writeFileSync(join(dir, 'events.qnt'), 'module events { val amount = 2 }');
    writeSpecInputs(root);
    const after = fingerprints(root);
    for (const [i, value] of after.entries()) {
      const consumes = unitPathsOf(value).some((path) =>
        path.endsWith('model.qnt')
      );
      expect(value !== before[i]).toBe(consumes);
    }
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
});

test('model changes invalidate the partitions that exercise the product route', () => {
  const root = fixture();
  try {
    mkdirSync(join(root, 'product/app-shell/specs'), { recursive: true });
    writeFileSync(
      join(root, 'product/play/example/package.json'),
      JSON.stringify({
        name: '@product/example',
        specDomains: ['example', 'app-shell'],
        specParts: 8,
      })
    );
    writeFileSync(
      join(root, 'product/app-shell/specs/app-shell.feature'),
      '@domain:app-shell\nFeature: Visiting\n  Scenario: first\n    Given a person\n'
    );
    const routes = join(root, 'specs', 'journeys.yaml');
    const chart = join(root, 'specs', 'product.machine.json');
    writeFileSync(routes, 'journeys: {}');
    writeFileSync(chart, '{}');
    writeSpecInputs(root);
    for (const file of [routes, chart]) {
      const before = fingerprints(root);
      writeFileSync(file, readFileSync(file, 'utf8') + '\n');
      writeSpecInputs(root);
      const after = fingerprints(root);
      expect(after.some((entry, i) => entry !== before[i])).toBe(true);
      for (const [i, entry] of after.entries()) {
        expect(entry !== before[i]).toBe(
          unitPathsOf(entry).includes(
            'product/app-shell/specs/app-shell.feature'
          )
        );
      }
    }
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
});
