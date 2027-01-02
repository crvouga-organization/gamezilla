import { expect, test } from 'bun:test';
import { join } from 'node:path';
import {
  readYamlFixture,
  valueAt,
} from '@platform/workspace-cli-harness/yaml-fixture';

const workflows = join(import.meta.dir, '../../../../.github/workflows');
const regular = readYamlFixture(join(workflows, 'verify-mobile-tests.yml'));
const guest = readYamlFixture(
  join(workflows, 'verify-mobile-guest-lessons.yml')
);
const job = valueAt(guest, 'jobs', 'mobile-ios-guest-lessons');

function steps(): readonly unknown[] {
  const list = valueAt(job, 'steps');
  if (!Array.isArray(list)) throw new Error('Missing iOS guest workflow steps');
  return list;
}

function step(id: string) {
  return steps().find((item) => valueAt(item, 'id') === id);
}

function script(id: string) {
  const body = valueAt(step(id), 'run');
  if (typeof body !== 'string') throw new Error('Missing ' + id);
  return body;
}

test('guest dispatch is isolated from scheduled mobile checks and their recovery', () => {
  expect(valueAt(regular, 'on', 'workflow_dispatch')).toBeNull();
  expect(valueAt(regular, 'on', 'schedule')).toBeArrayOfSize(1);
  expect(JSON.stringify(regular)).not.toMatch(/guest[-_]lessons/i);
  expect(valueAt(guest, 'on')).toEqual({ workflow_dispatch: null });
  expect(valueAt(guest, 'permissions')).toEqual({ contents: 'read' });
  expect(valueAt(guest, 'jobs')).toEqual({ 'mobile-ios-guest-lessons': job });
  expect(valueAt(job, 'runs-on')).toBe('macos-26');
  expect(valueAt(job, 'concurrency', 'group')).toStartWith(
    'mobile-ios-guest-lessons-'
  );
  expect(JSON.stringify(guest)).not.toMatch(
    /oauth|sign-in-trace|secrets\.|testflight|deploy-mobile|mobile-ios-derived/i
  );
});

test('the loopback build appends both fixtures after mobile sync only in the UI test source', () => {
  const prepare = steps().find(
    (item) => valueAt(item, 'uses') === './.github/actions/mobile-prepare'
  );
  expect(valueAt(prepare, 'with')).toEqual({
    tools: 'bun node',
    identity: '${{ vars.PRODUCT_IDENTITY_JSON }}',
    'api-origin': 'https://127.0.0.1:18443',
  });
  expect(steps().indexOf(prepare)).toBeLessThan(steps().indexOf(step('build')));
  const build = script('build');
  expect(build.match(/guest-lesson[\w-]*\.swift/g)).toEqual([
    'guest-lessons.swift',
    'guest-lesson-moves.swift',
  ]);
  expect(build).toContain('>> tests/offline-startup.swift');
  expect(build).toContain('MOBILE_API_HOST=127.0.0.1:18443');
  expect(build).toMatch(
    /SWIFT_ACTIVE_COMPILATION_CONDITIONS=.* IOS_GUEST_LESSONS/
  );
  expect(build).toContain('build-for-testing');
});

test('each attempt uses a clean simulator and preserves its own result when tests fail', () => {
  const simulator = script('simulator');
  expect(simulator).toContain('set -euo pipefail');
  expect(simulator).toMatch(
    /for attempt in 1 2; do\s+device=\$\(xcrun simctl create .*iPhone-17/
  );
  expect(simulator).toContain('simctl delete "$device"');
  expect(simulator.match(/-only-testing:\S+/g)).toEqual([
    '-only-testing:mobile-ui-tests/GuestLessonsTests/testOfflineGuestLessons',
  ]);
  expect(simulator).toContain('attempt-$attempt.xcresult');
  expect(simulator.trim()).toEndWith('exit 1');
  const upload = steps().at(-1);
  expect(valueAt(upload, 'if')).toBe('always()');
  expect(valueAt(upload, 'uses')).toStartWith('actions/upload-artifact@');
  expect(valueAt(upload, 'with', 'path')).toBe('${{ runner.temp }}/ios-guest');
  expect(valueAt(upload, 'with', 'overwrite')).toBe(true);
  expect(valueAt(upload, 'with', 'if-no-files-found')).toBe('error');
});

test('only the successful attempt supplies both the summary and exported attachments', () => {
  expect(valueAt(step('evidence'), 'env', 'ATTEMPT')).toBe(
    '${{ steps.simulator.outputs.attempt }}'
  );
  const evidence = script('evidence');
  expect(evidence).toContain('result="$guest/attempt-$ATTEMPT.xcresult"');
  expect(evidence).toContain('get test-results summary --path "$result"');
  expect(evidence).toContain('export attachments --path "$result"');
  expect(evidence).toContain('scripts/guest-lesson-evidence.ts');
});
