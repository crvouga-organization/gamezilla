import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { list, record } from './factory-samples';
import { verifyUiEvidence } from './factory-ui-evidence';

import { candidate, evidence } from './factory-ui-fixture';

const now = candidate.observedAt;

function requireWorkflowSteps(jobName: string, required: string[]) {
  const file = resolve(
    import.meta.dir,
    '../../../../.github/workflows/ui-quality.yml'
  );
  const workflow = record(Bun.YAML.parse(readFileSync(file, 'utf8')));
  const jobs = record(workflow['jobs']);
  const name = jobName.split(' ')[0]?.replace(':', '-') ?? '';
  const steps = list(record(jobs[name])['steps']).map(record);
  const names = steps
    .map((step) => step['name'])
    .filter((value) => typeof value === 'string')
    .map((value) =>
      value
        .replace('${{ github.event_name }}', candidate.event)
        .replace('${{ github.sha }}', candidate.revision)
    );
  expect(names.filter((name) => required.includes(name))).toEqual(required);
}

test('a full audit binds the PR head and tested merge result or exact queue revision', () => {
  for (const target of [
    candidate,
    { ...candidate, event: 'merge_group', revision: candidate.head },
  ]) {
    const { run, page } = evidence(target);
    if (target === candidate)
      for (const job of page.jobs)
        requireWorkflowSteps(
          job.name,
          job.steps.map((step) => step.name)
        );
    expect(verifyUiEvidence(target, run, page, now)).toEqual({
      ...target,
      shards: 2,
    });
  }
});

test('same-name manual reports, other repositories and stale attempts cannot qualify', () => {
  const { run, page } = evidence();
  for (const patch of [
    { event: 'workflow_dispatch' },
    { event: 'schedule' },
    { repository: { id: 12 } },
    { workflow_id: 14 },
    { id: 32 },
    { run_attempt: 1 },
    { head_sha: candidate.revision },
    { path: 'other' },
    { conclusion: 'skipped' },
  ]) {
    expect(() =>
      verifyUiEvidence(candidate, { ...run, ...patch }, page, now)
    ).toThrow();
  }
  for (const patch of [
    { revision: candidate.head },
    { event: 'merge_group' },
    { event: 'workflow_dispatch' },
  ]) {
    expect(() =>
      verifyUiEvidence({ ...candidate, ...patch }, run, page, now)
    ).toThrow();
  }
});

test('missing, duplicate, skipped and mixed-attempt UI evidence is rejected', () => {
  const { run, page } = evidence();
  const partial = page.jobs.slice(0, -1);
  expect(() =>
    verifyUiEvidence(candidate, run, { ...page, jobs: partial }, now)
  ).toThrow();
  expect(() =>
    verifyUiEvidence(
      candidate,
      run,
      {
        total_count: partial.length,
        jobs: partial,
      },
      now
    )
  ).toThrow();
  for (const job of page.jobs) {
    for (const step of job.steps) {
      const jobs = page.jobs.map((row) =>
        row === job
          ? { ...row, steps: row.steps.filter((s) => s !== step) }
          : row
      );
      expect(() =>
        verifyUiEvidence(candidate, run, { ...page, jobs }, now)
      ).toThrow();
    }
    for (const patch of [
      { steps: [...job.steps].reverse() },
      { steps: [...job.steps, ...job.steps] },
      { conclusion: 'cancelled' },
      { id: 0 },
      { run_attempt: 1 },
      { steps: [] },
      { steps: job.steps.map((step) => ({ ...step, conclusion: 'skipped' })) },
      page.jobs.at(-1) === job ? page.jobs[0] : page.jobs.at(-1),
    ]) {
      const jobs = page.jobs.map((item) =>
        item === job ? { ...item, ...patch } : item
      );
      expect(() =>
        verifyUiEvidence(candidate, run, { ...page, jobs }, now)
      ).toThrow();
    }
  }
});

test('all required UI jobs must finish within the current observation window', () => {
  const { run, page } = evidence();
  const boundary = new Date((now - 1799) * 1000)
    .toISOString()
    .replace('.000Z', 'Z');
  const fresh = page.jobs.map((job) => ({ ...job, completed_at: boundary }));
  expect(
    verifyUiEvidence(candidate, run, { ...page, jobs: fresh }, now).shards
  ).toBe(2);
  for (const job of page.jobs) {
    const withCompletion = (value: unknown) => ({
      ...page,
      jobs: page.jobs.map((item) =>
        item === job ? { ...item, completed_at: value } : item
      ),
    });
    for (const completion of [
      undefined,
      null,
      'invalid',
      boundary.slice(0, -1),
      new Date((now - 1800) * 1000).toISOString(),
      new Date(now * 1000 + 1).toISOString(),
    ]) {
      expect(() =>
        verifyUiEvidence(candidate, run, withCompletion(completion), now)
      ).toThrow();
    }
  }
});

test('UI observations require a fresh, explicit trusted time', () => {
  const { run, page } = evidence();
  for (const observedAt of [undefined, now - 1800, now + 1, now - 3]) {
    expect(() =>
      verifyUiEvidence({ ...candidate, observedAt }, run, page, now)
    ).toThrow();
  }
  expect(() => verifyUiEvidence(candidate, run, page, Number.NaN)).toThrow();
});
