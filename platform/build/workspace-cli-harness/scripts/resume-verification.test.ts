import { expect, test } from 'bun:test';
import { eligible, pending } from './resume-verification';

const file = 'verify-lint.yml';
const source = 'on:\n  push:\n    branches: [main]\n  workflow_dispatch:\n';

test('only unconditional main verification with a plain manual trigger is resumable', () => {
  expect(eligible(file, source)).toBe(true);
  for (const name of [
    'deploy-web.yml',
    'ops-resume-verification.yml',
    'verify-../deploy.yml',
  ])
    expect(eligible(name, source)).toBe(false);
  for (const other of [
    source.replace('main', 'develop'),
    source.replace('branches:', 'paths: [src/**]\n    branches:'),
    source.replace('workflow_dispatch:', 'schedule:'),
    source + '    inputs: {}',
    source + '  pull_request:',
  ])
    expect(eligible(file, other)).toBe(false);
});

function page(...results: (string | null)[]) {
  return {
    total_count: results.length,
    workflow_runs: results.map((conclusion) => ({
      path: '.github/workflows/' + file,
      run_attempt: 1,
      conclusion,
    })),
  };
}

test('missing or interrupted pushes get one dispatch per workflow and SHA', () => {
  for (const pushes of [
    page(),
    page('cancelled'),
    page('timed_out'),
    page('skipped'),
  ]) {
    expect(pending([file], pushes, page())).toEqual([file]);
    expect(pending([file], pushes, page('cancelled'))).toEqual([]);
  }
  for (const result of [null, 'success', 'failure', 'action_required']) {
    expect(pending([file], page(result, 'cancelled'), page())).toEqual([]);
    expect(pending([file], page(), page(result))).toEqual([]);
  }
  const retried = page('cancelled');
  for (const run of retried.workflow_runs) run.run_attempt = 2;
  expect(pending([file], retried, page())).toEqual([]);
});

test('bound writes independently of other runs and reject truncated history', () => {
  const files = Array.from({ length: 6 }, (_, i) => 'verify-' + i + '.yml');
  expect(pending(files, page('failure'), page('success'))).toEqual(
    files.slice(0, 4)
  );
  const truncated = { ...page(), total_count: 101 };
  expect(() => pending(files, truncated, page())).toThrow('Incomplete');
  expect(() => pending(files, page(), truncated)).toThrow('Incomplete');
});
