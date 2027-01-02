import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { recoverable } from './failure-workflow-history';
import { jsonRecordField } from './json-fields';
import { eligible, missedSince, pending } from './resume-verification';

const root = join(import.meta.dirname, '../../../..');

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

const workflows = join(root, '.github/workflows');
const yaml =
  'on:\n  schedule:\n    - cron: "0 * * * *"\n  workflow_dispatch:\n';
const created = Date.parse('2026-12-01T00:00:00Z');
const run = {
  id: 1,
  run_attempt: 1,
  path: '.github/workflows/verify-health.yml',
  event: 'schedule',
  head_sha: 'a'.repeat(40),
  html_url: '',
  created_at: '2027-01-01T02:10:00Z',
  updated_at: '2027-01-01T02:20:00Z',
  conclusion: 'success',
};

test('a missed schedule resumes before it is reported, once per missed tick', () => {
  const start = Date.parse(run.created_at);
  const before = Date.parse('2027-01-01T03:19:00Z');
  const late = Date.parse('2027-01-01T03:20:00Z');
  expect(missedSince(yaml, [run], created, before)).toBeUndefined();
  expect(missedSince(yaml, [run], created, late)).toBe(start);
  expect(
    missedSince(yaml, [{ ...run, conclusion: '' }], created, late)
  ).toBeUndefined();
  const retried = {
    ...run,
    event: 'workflow_dispatch',
    conclusion: 'cancelled',
    created_at: '2027-01-01T03:20:00Z',
  };
  expect(missedSince(yaml, [retried, run], created, late + 60000)).toBe(
    undefined
  );
  expect(missedSince(yaml, [], late - 30 * 60000, late)).toBe(
    late - 30 * 60000
  );
  expect(missedSince(yaml, [], late, late)).toBeUndefined();
});

test('optional inputs resume, required inputs and other triggers do not', () => {
  const late = Date.parse('2027-01-01T05:00:00Z');
  const resumes = (source: string) =>
    missedSince(source, [], created, late) !== undefined;
  const inputs = yaml + '    inputs:\n      scope:\n        type: string\n';
  expect(resumes(inputs)).toBeTrue();
  expect(resumes(inputs + '        required: true\n')).toBeFalse();
  expect(resumes(yaml + '  push:\n')).toBeFalse();
  expect(resumes(yaml.replace('  workflow_dispatch:\n', ''))).toBeFalse();
});

test('every scheduled workflow can be resumed', () => {
  const stuck = readdirSync(workflows).filter((name) => {
    const workflow: unknown = Bun.YAML.parse(
      readFileSync(join(workflows, name), 'utf8')
    );
    const on = jsonRecordField(workflow, 'on');
    return on && 'schedule' in on && !recoverable(workflow);
  });
  expect(stuck).toEqual([]);
});

test('one rejected start does not keep the other overdue workflows from starting', () => {
  const script = `
 const started=[];
 globalThis.fetch=async (url,options)=>{
  const {pathname}=new URL(url);
  const file=pathname.match(/workflows\\/([^/]+)/)[1];
  if(options.method==='POST'){
   started.push(file);
   return new Response(null,{status:file==='deploy-catalog.yml'?500:204});
  }
  if(pathname.endsWith('/runs'))return Response.json({workflow_runs:[]});
  return Response.json({created_at:'2026-01-01T00:00:00Z',state:file==='verify-cost.yml'?'disabled_manually':'active'});
 };
 const {resumeSchedules}=await import(${JSON.stringify(import.meta.resolve('./resume-verification'))});
 let failed=false;
 try{await resumeSchedules()}catch{failed=true}
 if(!failed)throw Error('a rejected start passed silently');
 for(const file of ['deploy-catalog.yml','ops-billing-sync.yml','verify-visual-regression.yml','verify-browser-journeys.yml'])
  if(!started.includes(file))throw Error(file+' was not started');
 for(const file of ['verify-cost.yml','deploy-web.yml'])
  if(started.includes(file))throw Error(file+' must not start');
 `;
  const result = Bun.spawnSync(
    [process.execPath, '--no-install', '-e', script],
    {
      cwd: root,
      env: { GH_TOKEN: 'fixture', GITHUB_REPOSITORY: 'example/repo' },
    }
  );
  expect(result.exitCode, result.stderr.toString()).toBe(0);
});
