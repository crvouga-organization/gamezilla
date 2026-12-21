import { expect, test } from 'bun:test';
import { retryPromotion } from './promotion-retry';

const head = 'a'.repeat(40);
const nowMs = Date.parse('2026-12-21T10:00:00Z');
const run = {
  id: 17, head_sha: head, head_branch: 'main', path: '.github/workflows/deploy.yml',
  event: 'push', status: 'completed', conclusion: 'failure', run_attempt: 1,
  created_at: '2026-12-21T09:55:00Z', head_repository: {full_name: 'o/r'},
};
const admission = 'Reserve the full promotion window before switching traffic';
const traffic = 'Switch traffic to the built version if it is newer than production';
const jobs = [
  'Build and upload release', 'Check release integrity', 'Publish release data',
  'Recover production', 'Promote release',
].map((name, index) => ({
  name, id: 20+index, run_id: 17, head_sha: head, status: 'completed',
  conclusion: index === 4 ? 'failure' : 'success',
  steps: index === 4 ? [{ name: admission, conclusion: 'failure' }, {name:traffic, conclusion:'skipped'}] : [],
}));

function replay(options: {latest?: unknown; evidence?: unknown; current?: string; recheck?: unknown; fail?: boolean} = {}) {
  const writes:string[]=[];
  let reads=0;
  const gh = (args: readonly string[]) => {
    const path=args[3] ?? '';
    if(args.includes('POST')) {
      writes.push(path);
      if(options.fail) throw new Error('lost response');
      return '';
    }
    if(path.includes('/workflows/')) return JSON.stringify({workflow_runs:[++reads===1 ? options.latest ?? run : options.recheck ?? run]});
    if(path.endsWith('/jobs')) return JSON.stringify(options.evidence ?? {total_count: jobs.length, jobs});
    if(path.endsWith('/commits/main')) return options.current ?? head;
    throw new Error('unexpected API path');
  };
  return {writes, execute:()=>retryPromotion({gh,repo:'o/r',nowMs,head})};
}

test('only retries the exact admission failure and never repeats an ambiguous write',()=>{
  const ok=replay();
  ok.execute();
  expect(ok.writes).toEqual(['repos/o/r/actions/jobs/24/rerun']);
  const lost=replay({fail:true});
  expect(lost.execute).toThrow('lost response');
  expect(lost.writes).toEqual(ok.writes);
});

test('refuses stale, superseded, manual, foreign and repeated attempts',()=>{
  for(const change of [{run_attempt:2},{event:'workflow_dispatch'},{head_sha:'b'.repeat(40)},{head_branch:'topic'},{path:'other'},{head_repository:{full_name:'foreign/r'}},{created_at:'invalid'},{created_at:'2026-12-21T08:00:00Z'},{conclusion:'success'},{status:'queued'}]){
    const trial=replay({latest:{...run,...change}});
    trial.execute();
    expect(trial.writes).toEqual([]);
  }
  for (const trial of [replay({current:'b'.repeat(40)}),replay({recheck:{...run,id:18}}),replay({recheck:{...run,run_attempt:2}})]) {
    trial.execute();
    expect(trial.writes).toEqual([]);
  }
});

test('never repeats exposure or accepts incomplete prerequisite or recovery evidence',()=>{
  for (const change of [
    {steps:[{name:traffic,conclusion:'failure'}]},
    {steps:[{name:admission,conclusion:'failure'},{name:traffic,conclusion:'success'}]},
    {steps:[]},{run_id:99},{head_sha:'b'.repeat(40)},{id:-1},
  ]){
    const trial=replay({evidence:{total_count:5,jobs:jobs.map((job,i)=>i===4?{...job,...change}:job)}});
    trial.execute();
    expect(trial.writes).toEqual([]);
  }
  for (const evidence of [{total_count:6,jobs},{total_count:4,jobs:jobs.slice(1)}, {total_count:5,jobs:jobs.map(j=>j.name==='Recover production'?{...j,conclusion:'failure'}:j)}]) {
    const trial=replay({evidence});
    trial.execute();
    expect(trial.writes).toEqual([]);
  }
});
