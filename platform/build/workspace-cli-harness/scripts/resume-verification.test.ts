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
// regression: missing-observer-for-redacted (issue 6103)
// A GITHUB_TOKEN dispatch creates the run but GitHub does not emit
// workflow_run for it, so the findings observer never runs and every
// resumed regression run files a missing-observer issue. Observer-backed
// workflows must wait for their own schedule instead.
test('findings-observer workflows are never resumed by a bot dispatch', () => {
  const last = { created_at: '2027-01-01T02:00:00Z', conclusion: 'failure' };
  const now = Date.parse('2027-01-01T03:00:00Z');
  for (const file of [
    'verify-regression-testing.yml',
    'verify-exploratory-testing.yml',
  ]) {
    const source = readFileSync(
      join(root, '.github/workflows', file),
      'utf8'
    );
    expect(overdue(file, source, last, now)).toBeFalse();
  }
});

test('production live journeys stay resumable while manual diagnostics stay excluded', () => {
  const liveFile = 'verify-live-journeys.yml';
  const liveSource = readFileSync(
    join(root, '.github/workflows', liveFile),
    'utf8'
  );
  const last = { created_at: '2027-01-01T02:00:00Z', conclusion: 'failure' };
  expect(
    overdue(liveFile, liveSource, last, Date.parse('2027-01-01T03:00:00Z'))
  ).toBeTrue();
  expect(
    overdue(liveFile, liveSource, last, Date.parse('2027-01-01T02:30:00Z'))
  ).toBeFalse();
  expect(
    overdue(
      liveFile,
      liveSource,
      { ...last, conclusion: null },
      Date.parse('2027-01-01T05:00:00Z')
    )
  ).toBeFalse();
  const diagFile = 'verify-live-journey-diagnostics.yml';
  const diagSource = readFileSync(
    join(root, '.github/workflows', diagFile),
    'utf8'
  );
  expect(
    overdue(diagFile, diagSource, last, Date.parse('2027-01-01T05:00:00Z'))
  ).toBeFalse();
