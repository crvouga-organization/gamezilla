import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { due, reconcile } from './failure-reconciliation';
import { definition } from './failure-workflow-history';
import { superseded } from './verification-replacement';
import {
  missingObservers,
  observedRun,
  observers,
  type Run,
  stalled,
} from './workflow-evidence';
import { scheduleDue } from './workflow-schedule';

const run: Run = {
  id: 10,
  path: '.github/workflows/tests.yml',
  head_sha: 'a'.repeat(40),
  html_url: 'https://github.com/example/repo/actions/runs/10',
  event: 'push',
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:01:00Z',
  conclusion: 'failure',
  run_attempt: 1,
};
const jobs = [
  { name: 'A', conclusion: 'failure' },
  { name: 'B', conclusion: 'timed_out' },
  { name: 'C', conclusion: 'skipped' },
];
const report = (
  r = run,
  j = jobs,
  issues: Map<string, { number: number; body: string }> = new Map()
) => reconcile(r, j, issues);
const failures = report();
const open = new Map(
  failures.map(({ key, body }, i) => [key, { number: i + 1, body }])
);
// regression: release-red-for-days-unnoticed
// regression: important-ci-failures-without-issues
// regression: ci-failure-issue-titled-by-run-name
test('discovers jobs, ignores conditional skips and deduplicates retries', () => {
  expect(failures).toHaveLength(2);
  expect(report(run, jobs, open)).toEqual([]);
  expect(report({ ...run, id: 11 }, jobs, open).map((a) => a.number)).toEqual([
    1, 2,
  ]);
});
test('only a later matching pass resolves the failure', () => {
  const success = [{ name: 'A', conclusion: 'success' }];
  const green = { ...run, id: 11, conclusion: 'success' };
  expect(report(green, success, open).map((a) => [a.number, a.state])).toEqual([
    [1, 'closed'],
  ]);
  for (const r of [
    { ...green, id: 9 },
    { ...green, event: 'workflow_dispatch' },
    { ...green, path: 'other.yml' },
  ])
    expect(report(r, success, open)).toEqual([]);
  expect(report(green, [{ name: 'A', conclusion: 'skipped' }], open)).toEqual(
    []
  );
});
test('startup, cancel and jobs that never start remain actionable', () => {
  expect(report(run, [])).toHaveLength(1);
  expect(report({ ...run, conclusion: 'cancelled' }, [])).toHaveLength(1);
  expect(report({ ...run, conclusion: 'success' }, [])).toHaveLength(0);
});
// regression: health-schedule-fired-a-day-late-leaving-a-day-unchecked
// regression: missed-nightly-waits-for-manual-dispatch
test('a late schedule gets grace and missed execution is detectable', () => {
  const start = Date.parse('2026-12-01T00:00Z');
  expect(due('5 * * * *', start, start + 4 * 60000)).toBe(false);
  expect(due('5 * * * *', start, start + 6 * 60000)).toBe(true);
});

test('a delayed deployment observer identifies the actual source and clears only its own gap', () => {
  const source = { ...run, name: 'publish', conclusion: 'success' };
  const now = Date.parse(source.updated_at) + 46 * 60000;
  const expected = new Map([['publish:success', ['check.yml', 'smoke.yml']]]);
  const observer = {
    ...source,
    id: 11,
    name: 'check',
    event: 'workflow_run',
    head_sha: 'b'.repeat(40),
    path: 'check.yml',
    display_title: 'check · source run 10 · ' + run.head_sha,
  };
  expect(observedRun(observer).head_sha).toBe(run.head_sha);
  expect(
    missingObservers([source, observer], expected, now - 120000, now).map(
      (r) => r.path
    )
  ).toEqual(['smoke.yml']);
  expect(
    missingObservers([source], expected, now - 120000, now - 90000)
  ).toEqual([]);
});
test('a scheduled skip and an execution past its deadline are observable', () => {
  const pending = { ...run, conclusion: '' };
  const now = Date.parse(run.created_at) + 60 * 60000;
  const config = (minutes: number) => ({
    jobs: { test: { 'timeout-minutes': minutes } },
  });
  expect(stalled(pending, config(10), now)).toBe(true);
  expect(stalled(pending, config(30), now)).toBe(false);
  expect(stalled(run, config(10), now)).toBe(false);
  expect(
    report({ ...run, event: 'schedule', conclusion: 'skipped' }, [])
  ).toHaveLength(1);
});

test('the last behavioral shard has its full timeout after two queued rounds', () => {
  const pending = {
    ...run,
    conclusion: '',
    path: '.github/workflows/verify-behavioral-tests.yml',
  };
  const deadline = Date.parse(run.created_at) + (3 * 150 + 45) * 60000;
  expect(stalled(pending, definition(pending.path), deadline)).toBe(false);
  expect(stalled(pending, definition(pending.path), deadline + 1)).toBe(true);
});

test('a skipped push job cannot resolve a workflow failure alongside a passing sibling', () => {
  const source = { ...run, path: '.github/workflows/verify-source.yml' };
  const known = new Map(
    report(source, []).map(({ key, body }) => [key, { number: 1, body }])
  );
  const green = { ...source, id: 12, conclusion: 'success' };
  const passed = { name: 'Typecheck', conclusion: 'success' };
  const skipped = { name: 'Lint', conclusion: 'skipped' };
  const changes = report(green, [passed, skipped], known);
  expect(changes.map((c) => c.state)).toEqual(['open']);
  expect(changes[0]?.title).toContain('Lint');
  expect(
    report(green, [passed, { ...skipped, conclusion: 'success' }], known)[0]
      ?.state
  ).toBe('closed');
});

// regression: failure-issue-waits-for-a-shard-name-that-no-longer-exists
test('retired shards recover only when all replacement shards pass', () => {
  const failed = report(run, [{ name: 'test (3/3)', conclusion: 'failure' }]);
  const prior = new Map(
    failed.map((c) => [c.key, { number: 1, body: c.body }])
  );
  const first = { name: 'test (1/2)', conclusion: 'success' };
  const second = { name: 'test (2/2)', conclusion: 'success' };
  const next = { ...run, id: 15, conclusion: 'success' };
  expect(
    report(next, [first, { ...second, conclusion: 'skipped' }], prior)
  ).toEqual([]);
  expect(report(next, [first], prior)).toEqual([]);
  expect(report(next, [first, second], prior)[0]?.state).toBe('closed');
});

const replacements = {
  'verify-game-tests.yml': 'Game Tests',
  'verify-fast-unit-tests.yml': 'Fast unit tests',
  'verify-worker-bundle.yml': 'Worker bundle',
  'verify-architecture.yml': 'Architecture',
  'verify-specifications.yml': 'Specifications',
  'verify-generated-files.yml': 'Generated',
};

const retiredAlertsApi = `
 const now=new Date().toISOString();
 const sha=c=>c.repeat(40);
 const encode=v=>encodeURIComponent(v).replaceAll('-','%2D');
 const alert=(number,file,path,event,job)=>({number,state:'open',user:{login:'github-actions[bot]'},body:[
  'Workflow \`.github/workflows/'+file+'\` · event \`schedule-watch\` · job \`schedule\`',
  '[Schedule history](https://github.com/example/repo/actions/workflows/'+file+') · commit \`'+sha('a')+'\`',
  '<!-- ci-result:'+encode(JSON.stringify(['.github/workflows/'+path,event]))+'.'+encode(job)+' 100 1 -->'].join('\\n\\n')});
 const retired=Object.entries(${JSON.stringify(replacements)});
 const issues=retired.map(([file,job],i)=>alert(i+1,file,'verify-source.yml','push',job));
 const unrelated=alert(99,'verify-retired.yml','verify-retired.yml','schedule-watch','schedule');
 issues.push(unrelated);
 const names=retired.map(([,job])=>job);
 const source={...${JSON.stringify(run)},path:'.github/workflows/verify-source.yml',head_sha:sha('b'),updated_at:now};
 let runs=[],outcome=()=>'success',ancestry='ahead';
 globalThis.fetch=async (url,options)=>{
  const {pathname,searchParams}=new URL(url);
  if(pathname.endsWith('/issues')){
   if(!options.method)return Response.json(issues.filter(i=>i.state===searchParams.get('state')));
   return Response.json({...JSON.parse(options.body),number:1000,state:'open',user:{login:'github-actions[bot]'}});
  }
  if(pathname.includes('/issues/')){
   const issue=issues.find(i=>i.number===Number(pathname.split('/').at(-1)));
   if(options.method)Object.assign(issue,JSON.parse(options.body));
   return Response.json(issue);
  }
  if(pathname.includes('/compare/'))return Response.json({status:ancestry});
  if(pathname.endsWith('/jobs'))return Response.json({jobs:names.map(name=>{
   const conclusion=outcome(name);
   return {name,conclusion,steps:conclusion==='cancelled'?[]:[{name:'Run the task graph',conclusion}]};
  })});
  if(pathname.endsWith('/actions/workflows'))return Response.json({workflows:[]});
  if(pathname.endsWith('/actions/runs'))return Response.json({total_count:runs.length,workflow_runs:runs});
  if(pathname.endsWith('/runs'))return Response.json({workflow_runs:[]});
  throw Error(pathname);
 };
 const {sweep}=await import(${JSON.stringify(import.meta.resolve('./failure-reconciliation'))});
`;

test('retired schedule alerts close only on their own replacement job passing at a later revision', () => {
  fixture(`
${retiredAlertsApi}
 const expectOpen=async (label,expected)=>{
  await sweep();
  const open=issues.filter(i=>i.state==='open').map(i=>i.number).join();
  if(open!==expected.join())throw Error(label+' left open '+open);
 };
 const all=issues.map(i=>i.number);
 await expectOpen('no replacement run',all);
 runs=[{...source,id:200,conclusion:null}];
 await expectOpen('unfinished replacement run',all);
 for(const conclusion of ['failure','cancelled','skipped']){
  outcome=()=>conclusion;
  runs=[{...source,id:200,conclusion:conclusion==='skipped'?'success':conclusion}];
  await expectOpen(conclusion,all);
 }
 outcome=()=>'success';
 runs=[{...source,id:201,conclusion:'failure',path:'.github/workflows/verify-other.yml'}];
 await expectOpen('another workflow',all);
 ancestry='behind';
 runs=[{...source,id:202,conclusion:'failure'}];
 await expectOpen('an older revision',all);
 ancestry='ahead';
 const remaining=[...all];
 for(const [index,passing] of names.entries()){
  outcome=name=>name===passing?'success':'failure';
  runs=[{...source,id:300+index,conclusion:'failure'}];
  remaining.shift();
  await expectOpen(passing,remaining);
 }
 if(unrelated.state!=='open')throw Error('unrelated alert closed');
`);
});

test('every retired schedule alert maps to a job Verify Source still runs on push', () => {
  const root = join(import.meta.dir, '../../../../.github/workflows');
  const source = readFileSync(join(root, 'verify-source.yml'), 'utf8');
  expect(source).toContain('push:');
  for (const [file, job] of Object.entries(replacements)) {
    expect(existsSync(join(root, file)), file).toBe(false);
    expect(source).toContain(`{ scope: ${job},`);
  }
});

// regression: release-issue-tracks-a-job-that-never-ran
test('cancelled jobs without steps do not strand a conditional job issue', () => {
  const failed = report({ ...run, conclusion: 'cancelled' }, [
    { name: 'migration', conclusion: 'cancelled' },
  ]);
  expect(failed[0]?.title).toContain('workflow execution');
});

test('a displaced pending sweep leaves the active sweep responsible for its checkpoint', () => {
  const prior = {
    ...run,
    event: 'workflow_dispatch',
    path: '.github/workflows/ops-failure-reconciliation.yml',
    conclusion: 'cancelled',
  };
  const next = [{ ...prior, id: 11, event: 'schedule' }];
  expect(superseded(prior, [], next)).toBe(true);
  expect(
    superseded(
      prior,
      [
        {
          name: 'report',
          conclusion: 'cancelled',
          steps: [{ name: 'sweep', conclusion: 'cancelled' }],
        },
      ],
      next
    )
  ).toBe(false);
  expect(superseded(prior, [], [])).toBe(false);
});

test('unconditional green jobs need no detail reads, matrix and recovery still do', () => {
  fixture(`
const {sweep}=await import(${JSON.stringify(import.meta.resolve('./failure-reconciliation'))});
const names=['source','behavioral-tests','schema-evolution','secret-scanning'];
const runs=names.map((name,id)=>({...${JSON.stringify(run)},id:id+1,conclusion:'success',updated_at:new Date().toISOString(),path:'.github/workflows/verify-'+name+'.yml'}));
const details=[], reports=[];
globalThis.fetch=async (url,options)=>{
 const {pathname}=new URL(url);
 if(pathname.endsWith('/issues')){
  if(!options.method)return Response.json([]);
  const issue={...JSON.parse(options.body),state:'open',number:1,user:{login:'github-actions[bot]'}};
  reports.push(issue);
  return Response.json(issue);
 }
 if(pathname.endsWith('/actions/workflows'))return Response.json({workflows:[]});
 if(pathname.endsWith('/actions/runs'))return Response.json({total_count:runs.length,workflow_runs:runs});
 if(pathname.endsWith('/runs'))return Response.json({workflow_runs:[]});
 if(pathname.endsWith('/jobs')){
  const id=pathname.split('/').at(-4);
  details.push(id);
  const source = Bun.YAML.parse(await Bun.file(runs[Number(id)-1].path).text());
  const matrix = Object.values(source.jobs)[0].strategy.matrix;
  return Response.json({jobs:(matrix.include ?? matrix.shard).map(row=>({name:row.scope ?? 'Behavior ('+row+')',conclusion:'success'}))});
 }
 throw Error(pathname);
};
await sweep();
if(details.join()!=='1,2'||reports.length)throw Error('job detail reads '+details);
runs.splice(1);
const fetchComplete=globalThis.fetch;
globalThis.fetch=async (url,options)=>url.endsWith('page=1')&&url.includes('/jobs?')?Response.json({jobs:[]}):fetchComplete(url,options);
await sweep();
if(reports.length!==1||!reports[0].body.includes('incomplete job coverage'))throw Error('incomplete matrix passed');
`);
});

const issueApi = `
 const failed={...${JSON.stringify(run)},updated_at:new Date().toISOString()};
 const issues=[];
 const checkpoint=new Date(Date.now()-45*60000).toISOString();
 let reject=true,ancestry='behind',writes=0,lose=true,later=[];
 globalThis.fetch=async (url,options)=>{
  const {pathname,searchParams}=new URL(url);
  if(pathname.endsWith('/issues')){
    if(!options.method)return Response.json(searchParams.get('state')==='open'?[...issues.filter(i=>i.state==='open'),{number:1,state:'open',body:null,user:{login:'user'}}]:!searchParams.has('since')?(()=>{throw Error('unbounded history')})():issues.filter(i=>i.state==='closed'));
    if(reject)return new Response(null,{status:403});
    const body=JSON.parse(options.body);
    if('assignees' in body||body.labels[0]!=='ci-failure')throw Error('unexpected issue fields');
    const issue={...body,state:'open',number:42+issues.length,user:{login:'github-actions[bot]'}};
    issues.push(issue);
    if(lose){lose=false;throw Error('response lost')}
    return Response.json(issue);
  }
  if(pathname.endsWith('/issues/42')&&!options.method){
    issues[0].body+=' edited during sweep';
    return Response.json(issues[0]);
  }
  if(pathname.endsWith('/issues/42')&&options.method==='PATCH'){
   const patch=JSON.parse(options.body);
   if('title' in patch||'assignees' in patch||'labels' in patch)throw Error('clobbered issue fields');
   writes++;
   Object.assign(issues[0],patch);
   if(writes===1)throw Error('close response lost');
   return Response.json(issues[0]);
  }
  if(pathname.includes('/compare/'))return Response.json({status:ancestry});
  if(pathname.endsWith('/jobs'))return Response.json({jobs:[{name:'tests',conclusion:pathname.includes('/runs/12/')?'failure':failed.conclusion}]});
  if(pathname.endsWith('/actions/workflows'))return Response.json({workflows:[]});
  if(pathname.endsWith('/actions/runs')){
    if(Date.parse(searchParams.get('created').split('..')[0])>Date.parse(checkpoint))throw Error('lost checkpoint');
    return Response.json({total_count:1,workflow_runs:[failed,...later]});
  }
  if(pathname.endsWith('/runs'))return Response.json({workflow_runs:[{created_at:checkpoint}]});
  throw Error(pathname);
 };
`;

// regression: nightly-issue-reporting-silent-failure
// regression: failure-issues-assigned-to-organization
test('coalesced sweeps replay interrupted writes from the last successful checkpoint', () => {
  const script = `
${issueApi}
 const {sweep}=await import(${JSON.stringify(import.meta.resolve('./failure-reconciliation'))});
 await sweep().then(()=>{throw Error('expected error')},e=>{if(!e.message.includes('403'))throw e});
 reject=false;
 await sweep().then(()=>{throw Error('expected lost response')},e=>{if(e.message!=='response lost')throw e});
 issues[0].body=issues[0].body.slice(issues[0].body.indexOf('<!--'))+' human notes';
 later=[{...failed,id:12}];
 await sweep();
 await sweep();
 if(issues.length!==1)throw Error('duplicate or missing issue');
 later[0].updated_at=new Date(Date.now()-50*60000).toISOString();
 failed.id++;
 failed.conclusion='success';
 failed.head_sha='b'.repeat(40);
 await sweep();
 if(issues[0].state!=='open')throw Error('stale check closed the issue');
 ancestry='ahead';
 await sweep();
 if(writes||issues[0].state!=='open')throw Error('silent repeat or delayed green wrote');
 later=[];
 ancestry='behind';
 await sweep();
 if(writes)throw Error('stale revision closed');
 ancestry='ahead';
 failed.id=13;
 await sweep().then(()=>{throw Error('expected lost close')},e=>{if(e.message!=='close response lost')throw e});
 await sweep();
 if(issues.length!==1||issues[0].state!=='closed')throw Error('missing verified recovery');
 failed.id++;
 failed.conclusion='failure';
 await sweep();
 await sweep();
 if(issues.length!==2||issues[0].state!=='closed'||issues[1].state!=='open'||writes!==1)throw Error('recurrence must create exactly once');
 if(!issues[0].body.endsWith(' human notes edited during sweep'))throw Error('lost edits');
 `;
  fixture(script);
});

function fixture(script: string) {
  const result = Bun.spawnSync(
    [process.execPath, '--no-install', '-e', script],
    {
      cwd: join(import.meta.dir, '../../../..'),
      env: {
        GH_TOKEN: 'fixture',
        GITHUB_REPOSITORY: 'example/repo',
        GITHUB_RUN_ID: '151',
        GITHUB_RUN_ATTEMPT: '1',
        GITHUB_SHA: 'b'.repeat(40),
        TZ: 'UTC',
      },
    }
  );
  expect(result.exitCode, result.stderr.toString()).toBe(0);
}

test('duplicate job names produce one result and a failure wins over a pass', () => {
  const bad = { name: 'A', conclusion: 'failure' };
  const good = { name: 'A', conclusion: 'success' };
  for (const attempts of [
    [bad, bad],
    [bad, good],
    [good, bad],
  ]) {
    expect(
      report({ ...run, id: 11 }, attempts, open).map((c) => c.state)
    ).toEqual(['open']);
  }
});

test('reporting only reads Actions and writes issues', () => {
  const source = readFileSync(
    join(
      import.meta.dir,
      '../../../../.github/workflows/ops-failure-reconciliation.yml'
    ),
    'utf8'
  );
  expect(Bun.YAML.parse(source)).toMatchObject({
    on: { schedule: expect.any(Array), workflow_dispatch: null },
    concurrency: {
      group: 'failure-reconciliation',
      'cancel-in-progress': false,
    },
    jobs: {
      reconcile: {
        permissions: { contents: 'read', actions: 'read', issues: 'write' },
      },
    },
  });
  expect(source).not.toContain('queue:');
  expect(source).not.toMatch(/actions: write|\/dispatches|secrets\./);
});

test('reports include the revision, failing job and step without embedding logs or executable markup', () => {
  const [failure] = reconcile(
    { ...run, run_attempt: 2 },
    [
      {
        name: 'Unit @team',
        conclusion: 'failure',
        steps: [{ name: 'Build <img>\n@team', conclusion: 'failure' }],
      },
    ],
    new Map()
  );
  expect(failure?.body).toContain(run.html_url);
  expect(failure?.body).toContain('failure during Build');
  expect(failure?.body).toContain(run.head_sha);
  expect(failure?.body).not.toMatch(
    /To reproduce|Occurrences|Impact:|First observed/
  );
  expect(failure?.body).not.toMatch(/<img>|@team/);
  expect(failure?.title).not.toContain('@team');
  expect(failure?.body.match(/<!--/g)).toHaveLength(1);
});

test('a failed production smoke requires recovery observation, green smoke does not', () => {
  const smoke = { ...run, name: 'Verify Production Smoke' };
  const paths = observers();
  const now = Date.parse(smoke.updated_at) + 46 * 60000;
  expect(missingObservers([smoke], paths, now - 120000, now)).toMatchObject([
    { path: '.github/workflows/repair-production.yml' },
  ]);
  expect(
    missingObservers(
      [{ ...smoke, conclusion: 'success' }],
      paths,
      now - 120000,
      now
    )
  ).toEqual([]);
});

test('a failed replay or exploration still requires its findings observer', () => {
  const now = Date.parse(run.updated_at) + 46 * 60000;
  for (const name of [
    'Verify Regression Testing',
    'Verify Exploratory Testing',
  ]) {
    const expected = observers();
    expect(
      missingObservers([{ ...run, name }], expected, now - 120000, now)
    ).toMatchObject([{ path: expect.stringMatching(/-findings.yml$/) }]);
  }
});

test('runs without an observer share one issue that closes once a later run is observed', () => {
  const script = `
 const now=Date.now();
 const at=minutes=>new Date(now-minutes*60000).toISOString();
 const sha=digit=>digit.repeat(40);
 const url=id=>'https://github.com/example/repo/actions/runs/'+id;
 const file='.github/workflows/ops-regression-findings.yml';
 const scope=encodeURIComponent(JSON.stringify([file,'missing-observer'])).replaceAll('-','%2D');
 const source=(id,minutes)=>({id,name:'Verify Regression Testing',path:'.github/workflows/verify-regression-testing.yml',event:'workflow_dispatch',head_sha:sha(String(id)[0]),html_url:url(id),run_attempt:1,created_at:at(minutes),updated_at:at(minutes),conclusion:'failure'});
 const observer=(id,of,minutes)=>({...source(id,minutes),name:'Ops Regression Findings',path:file,conclusion:'success',display_title:'Ops Regression Findings · attempt 1 · source run '+of+' · '+sha(String(of)[0])});
 let runs=[source(20,48),source(30,47)];
 const issues=[{number:1,state:'open',user:{login:'github-actions[bot]'},title:'old',
  body:'old\\n\\n[Run 10, attempt 1]('+url(10)+') · commit \`'+sha('1')+'\`\\n\\n<!-- ci-result:'+scope+'.source%20run%2010 10 1 '+sha('1')+' - -->'}];
 const open=()=>issues.filter(i=>i.state==='open'&&i.body.includes(scope));
 globalThis.fetch=async (input,options)=>{
  const {pathname,searchParams}=new URL(input);
  if(pathname.endsWith('/actions/workflows'))return Response.json({workflows:[]});
  if(pathname.endsWith('/jobs'))return Response.json({jobs:[{name:'job',conclusion:pathname.includes('/40/')||pathname.includes('/50/')?'success':'failure'}]});
  if(pathname.endsWith('/actions/runs'))return Response.json({total_count:runs.length,workflow_runs:runs});
  if(pathname.endsWith('/runs'))return Response.json({workflow_runs:[]});
  if(pathname.includes('/compare/'))return Response.json({status:'diverged'});
  if(pathname.endsWith('/issues')){
    if(!options.method)return Response.json(issues.filter(i=>i.state===searchParams.get('state')));
    const issue={...JSON.parse(options.body),state:'open',number:issues.length+1,user:{login:'github-actions[bot]'}};
    issues.push(issue);
    return Response.json(issue);
  }
  const found=issues.find(i=>i.number===Number(pathname.split('/').at(-1)));
  if(options.method==='PATCH')Object.assign(found,JSON.parse(options.body));
  return Response.json(found);
 };
 const {sweep}=await import(${JSON.stringify(import.meta.resolve('./failure-reconciliation'))});
 await sweep();
 if(open().length!==1||open()[0].number!==1)throw Error('repeated gaps opened '+open().length+' issues');
 if(!open()[0].body.includes('[Run 30, attempt 1]'))throw Error('latest gap missing');
 runs=[...runs,observer(40,20,5)];
 await sweep();
 if(open().length!==1)throw Error('an observer of an older run hid the newest gap');
 runs=[...runs,source(35,10),observer(50,35,4)];
 await sweep();
 if(open().length)throw Error('recovery left the issue open');
 `;
  fixture(script);
});

test('newly created workflows are not overdue before their first post-creation tick plus grace', () => {
  const createdAt = Date.parse('2026-12-31T21:36:52Z');
  const crons = [{ cron: '2-57/5 * * * *' }];
  const shortlyAfterCreation = Date.parse('2026-12-31T21:44:25Z');
  const missed = (start: number, now: number) =>
    scheduleDue(crons, { start, now, createdAt });
  for (const start of [
    0,
    Date.parse('2026-12-31T19:01:58Z'),
    shortlyAfterCreation - 3600000 - 45 * 60000,
  ])
    expect(missed(start, shortlyAfterCreation)).toBe(false);
  expect(missed(0, Date.parse('2026-12-31T22:21:00Z'))).toBe(false);
  const late = Date.parse('2026-12-31T22:25:00Z');
  expect(missed(0, late)).toBe(true);
  expect(missed(Date.parse('2026-12-31T21:45:00Z'), late)).toBe(false);
});

test('sweep ignores newly created workflows before grace and flags them once a post-creation tick is missed', () => {
  const script = `
 const now=Date.now();
 const path='.github/workflows/ops-failure-reconciliation.yml';
 let createdAt=new Date(now-7*60000).toISOString();
 let scheduledRuns=[];
 const issues=[];
 globalThis.fetch=async (url,options)=>{
  const {pathname,searchParams}=new URL(url);
  if(pathname.endsWith('/actions/workflows'))return Response.json({workflows:[{path,created_at:createdAt}]});
  if(pathname.endsWith('/issues')){
    if(!options.method)return Response.json(searchParams.get('state')==='open'?issues:[]);
    const issue={...JSON.parse(options.body),state:'open',number:issues.length+1,user:{login:'github-actions[bot]'}};
    issues.push(issue);
    return Response.json(issue);
  }
  if(pathname.includes('/issues/')&&!options.method)return Response.json(issues[0]);
  if(pathname.includes('/issues/')&&options.method==='PATCH'){
    const found=issues.find(i=>i.number===Number(pathname.split('/').at(-1)));
    Object.assign(found,JSON.parse(options.body));
    return Response.json(found);
  }
  if(pathname.includes('/compare/'))return Response.json({status:'ahead'});
  if(pathname.endsWith('/actions/runs'))return Response.json({total_count:0,workflow_runs:[]});
  if(pathname.endsWith('/runs'))return Response.json({workflow_runs:searchParams.get('event')==='schedule'?scheduledRuns:[]});
  throw Error(pathname);
 };
 const {sweep}=await import(${JSON.stringify(import.meta.resolve('./failure-reconciliation'))});
 await sweep();
 if(issues.length!==0)throw Error('newly created workflow reported overdue');
 createdAt=new Date(now-60*60000).toISOString();
 await sweep();
 if(issues.length!==1||issues[0].state!=='open')throw Error('missed post-creation schedule not reported');
 await sweep();
 if(issues.length!==1||issues[0].state!=='open')throw Error('open overdue issue closed without a scheduled run');
 const at=new Date(now-5*60000).toISOString();
 scheduledRuns=[{id:1,run_attempt:1,path,event:'schedule',head_sha:'b'.repeat(40),html_url:'',created_at:at,updated_at:at,conclusion:'success'}];
 process.env.GITHUB_RUN_ID='152';
 await sweep();
 if(issues[0].state!=='closed')throw Error('scheduled run did not close overdue issue');
 `;
  fixture(script);
});

test('observer coverage is specific to the source SHA and deployment attempt', () => {
  const source = {
    ...run,
    run_attempt: 2,
    name: 'deploy',
    conclusion: 'success',
  };
  const now = Date.parse(source.updated_at) + 46 * 60000;
  const observed = (attempt: number, sha: string) =>
    missingObservers(
      [
        source,
        {
          ...source,
          id: 11,
          event: 'workflow_run',
          path: 'check.yml',
          name: 'check',
          display_title:
            'check · attempt ' + attempt + ' · source run 10 · ' + sha,
        },
      ],
      new Map([['deploy:success', ['check.yml']]]),
      now - 120000,
      now
    );
  expect(observed(1, run.head_sha)).toHaveLength(1);
  expect(observed(2, 'b'.repeat(40))).toHaveLength(1);
  expect(observed(2, run.head_sha)).toEqual([]);
});

test('only an exact live observation clears a smoke issue and reduced incident data survives recovery', () => {
  const smoke = {
    ...run,
    path: '.github/workflows/verify-production-smoke.yml',
    event: 'workflow_run',
    display_title:
      'Verify Production Smoke · attempt 2 · source run 9 · ' + run.head_sha,
  };
  const name = 'Production smoke';
  const step = (name: string) => ({ name, conclusion: 'success' });
  const failed = reconcile(
    smoke,
    [
      {
        name,
        conclusion: 'failure',
        steps: [
          { name: 'Inspect the opening', conclusion: 'failure' },
          step('Missing opening part compact'),
          step('Missing opening part module'),
          step('Missing opening part unsafe'),
        ],
      },
    ],
    new Map()
  );
  const known = new Map(
    failed.map(({ key, body }) => [key, { number: 10, body }])
  );
  for (const issue of known.values())
    issue.body =
      'Source run 1 attempt 1\n' + issue.body.slice(issue.body.indexOf('<!--'));
  const green = { ...smoke, id: 12, conclusion: 'success' };
  const passed = {
    name,
    conclusion: 'success',
    steps: [step('Live opening matches the deployment')],
  };
  expect(reconcile(green, [{ ...passed, steps: [] }], known)).toEqual([]);
  expect(
    reconcile(
      {
        ...green,
        display_title: green.display_title.replace('attempt 2', 'attempt 1'),
      },
      [passed],
      known
    )
  ).toEqual([]);
  const delayed = {
    ...green,
    id: 99,
    display_title: green.display_title.replace('source run 9', 'source run 8'),
  };
  expect(reconcile(delayed, [passed], known)).toEqual([]);
  const closed = reconcile(green, [passed], known);
  expect(closed[0]?.state).toBe('closed');
  expect(failed[0]?.body).toContain('Opening regression v1: compact,module');
  expect(failed[0]?.body).not.toContain('unsafe');
});

test('issue evidence and identity do not expose credentials in job or step names', () => {
  const failed = reconcile(
    run,
    [
      {
        name: 'test token=privateValue',
        conclusion: 'failure',
        steps: [
          {
            name: 'GET https://example.com/secretValue',
            conclusion: 'failure',
          },
        ],
      },
    ],
    new Map()
  );
  expect(JSON.stringify(failed)).not.toMatch(/privateValue|secretValue/);
});

test('separate failed steps in a single job require their own successful execution', () => {
  const step = (name: string, conclusion: string) => ({ name, conclusion });
  const results = reconcile(
    run,
    [
      {
        name: 'build',
        conclusion: 'failure',
        steps: [step('compile', 'failure'), step('retain', 'failure')],
      },
    ],
    new Map()
  );
  expect(results).toHaveLength(2);
  const known = new Map(
    results.map(({ key, body }, i) => [key, { number: i + 1, body }])
  );
  const next = {
    ...run,
    id: 11,
    created_at: '2026-12-02T00:00:00Z',
    updated_at: '2026-12-02T00:01:00Z',
  };
  const repeated = reconcile(
    next,
    [
      {
        name: 'build',
        conclusion: 'failure',
        steps: [step('retain', 'failure')],
      },
    ],
    known
  );
  expect(repeated.map((item) => item.number)).toEqual([2]);
  const closed = reconcile(
    { ...next, conclusion: 'success' },
    [
      {
        name: 'build',
        conclusion: 'success',
        steps: [step('compile', 'success'), step('retain', 'skipped')],
      },
    ],
    known
  );
  expect(closed.map((item) => [item.number, item.state])).toEqual([
    [1, 'closed'],
  ]);
});

test('a new failing revision reaches the repair worker without duplicating the issue', () => {
  fixture(`
${issueApi}
 const {sweep}=await import(${JSON.stringify(import.meta.resolve('./failure-reconciliation'))});
 reject=false;
 lose=false;
 failed.path='.github/workflows/verify-source.yml';
 ancestry='ahead';
 await sweep();
 failed.id++;
 await sweep();
 if(writes)throw Error('same revision wrote');
 failed.id++;
 failed.head_sha='b'.repeat(40);
 failed.html_url='https://github.com/example/repo/actions/runs/12';
 await sweep().catch(e=>{if(e.message!=='close response lost')throw e});
 await sweep();
 if(writes!==1||issues.length!==1||issues[0].state!=='open'||!issues[0].body.includes(' 12 1 '+failed.head_sha+' - -->'))throw Error('stale failure revision');
 if(!issues[0].body.includes('[Run 12, attempt 1]('+failed.html_url+')')||!issues[0].body.includes('edited during sweep'))throw Error('stale visible evidence or lost notes');
 `);
});
