import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  readYamlFixture,
  valueAt,
} from '@platform/workspace-cli-harness/yaml-fixture';

const ROOT = join(import.meta.dirname, '../../../..');

function readText(relativePath: string): string {
  return readFileSync(join(ROOT, relativePath), 'utf8');
}

test('promoting an existing Play build starts neither native release', () => {
  const workflow = readYamlFixture(
    join(ROOT, '.github/workflows/deploy-mobile.yml')
  );
  for (const job of ['mobile-android', 'mobile-play', 'mobile-testflight']) {
    expect(valueAt(workflow, 'jobs', job, 'if')).toContain(
      '!inputs.promote_play_version_code'
    );
    expect(JSON.stringify(valueAt(workflow, 'jobs', job, 'steps'))).toContain(
      '1000000 + GITHUB_RUN_NUMBER'
    );
  }
});

test('signed mobile builds are archived even when store submission fails, then checked separately', () => {
  const workflow = readYamlFixture(
    join(ROOT, '.github/workflows/deploy-mobile.yml')
  );
  const verification = readText('.github/workflows/verify-mobile.yml');
  expect(verification).not.toContain('secrets.');
  expect(verification).toContain('runs/$RUN_ID/attempts/$ATTEMPT/jobs');
  for (const [job, publish, os, signature] of [
    [
      'mobile-play',
      'Release to internal testers',
      'android',
      'jarsigner -verify',
    ],
    [
      'mobile-testflight',
      'Upload to TestFlight internal testing',
      'ios',
      'codesign --verify',
    ],
  ] as const) {
    const steps = valueAt(workflow, 'jobs', job, 'steps');
    if (!Array.isArray(steps)) throw new Error('missing mobile release steps');
    const submitted = steps.findIndex(
      (step: unknown) => valueAt(step, 'name') === publish
    );
    expect(submitted).toBeGreaterThan(0);
    const signing = steps.find(
      (step: unknown) => valueAt(step, 'id') === 'signed'
    );
    expect(verification).toContain(
      'index("' + String(valueAt(signing, 'name')) + '")'
    );
    expect(JSON.stringify(steps)).not.toContain(signature);
    const evidence = steps.slice(submitted + 1);
    expect(evidence).toHaveLength(2);
    for (const step of evidence)
      expect(valueAt(step, 'if')).toBe(
        "${{ !cancelled() && steps.signed.outcome == 'success' }}"
      );
    expect(valueAt(evidence[0], 'uses')).toStartWith('actions/attest@');
    expect(valueAt(evidence[1], 'with', 'name')).toBe(
      'signed-' + os + '-${{ github.sha }}-${{ github.run_attempt }}'
    );
    expect(verification).toContain(signature);
    expect(verification).toContain(
      'signed-' +
        os +
        '-${{ github.event.workflow_run.head_sha }}-${{ github.event.workflow_run.run_attempt }}'
    );
  }
  expect(verification).toContain('--source-digest "$SOURCE"');
});

test('mobile observers trust only the intended main deployment and read the exact run attempt', () => {
  for (const suffix of ['mobile', 'mobile-ota']) {
    const deploy = readYamlFixture(
      join(ROOT, '.github/workflows/deploy-' + suffix + '.yml')
    );
    const text = readText('.github/workflows/verify-' + suffix + '.yml');
    const observer = Bun.YAML.parse(text);
    expect(valueAt(observer, 'on', 'workflow_run', 'workflows')).toEqual([
      valueAt(deploy, 'name'),
    ]);
    expect(text).toContain(
      "github.event.workflow_run.path == '.github/workflows/deploy-" +
        suffix +
        ".yml'"
    );
    expect(text).toContain("github.event.workflow_run.head_branch == 'main'");
    expect(text).toContain(
      'github.event.workflow_run.head_repository.full_name == github.repository'
    );
    expect(text).toContain('run-id: ${{ github.event.workflow_run.id }}');
    expect(text).toContain(
      'source run ${{ github.event.workflow_run.id }} · ${{ github.event.workflow_run.head_sha }}'
    );
  }
});

test('OTA verifies the exact published checksum without consulting the moving native descriptor', () => {
  const deploy = readText('.github/workflows/deploy-mobile-ota.yml');
  const verify = readText('.github/workflows/verify-mobile-ota.yml');
  expect(deploy).not.toContain('verify-mobile-update.ts');
  expect(deploy).toContain(
    'mobile-ota-${{ github.sha }}-${{ github.run_attempt }}'
  );
  expect(deploy).toContain('steps.publish.outputs.checksum');
  // regression: mobile-ota-history-fetch-crashes-git
  expect(deploy).not.toContain('--unshallow');
  expect(deploy).toContain('"$RUNNER_TEMP/main-history.git"');
  expect(deploy).toContain(
    'MAIN_HISTORY_DIR: ${{ runner.temp }}/main-history.git'
  );
  expect(verify).toContain(
    'mobile-ota-${{ github.event.workflow_run.head_sha }}-${{ github.event.workflow_run.run_attempt }}'
  );
  expect(verify).toContain(
    'MOBILE_COMMIT: ${{ github.event.workflow_run.head_sha }}'
  );
  expect(verify).toContain('mobile-ota/mobile.sha256');
  expect(verify).toContain('verify-mobile-update.ts');
});

test('native releases follow icon inputs and check the exact TestFlight build after upload', () => {
  const workflow = readYamlFixture(
    join(ROOT, '.github/workflows/deploy-mobile.yml')
  );
  const paths = valueAt(workflow, 'on', 'push', 'paths');
  for (const input of [
    'app-icon.ts',
    'artwork.ts',
    'color-palette.ts',
    'palette-values.ts',
    'design-tokens.json',
  ]) {
    expect(paths).toContain('platform/ui/ui-shared/src/' + input);
  }
  const status = valueAt(workflow, 'jobs', 'testflight-availability');
  expect(valueAt(status, 'needs')).toBe('mobile-testflight');
  expect(JSON.stringify(status)).toContain('1000000 + GITHUB_RUN_NUMBER');
  expect(JSON.stringify(status)).toContain('upload-ios.mjs verify');
});
