// @io-wall-ok process environment
import { execFileSync, spawn } from 'node:child_process';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { names } from '@pkgs/experience-harness-ts/catalog';
import type { Scenario } from '@pkgs/experience-harness-ts/contracts';
import { decodeVideos } from '@pkgs/experience-harness-ts/media';
import { select } from '@pkgs/experience-harness-ts/select';
import { changes } from '@pkgs/experience-harness-ts/version';
import type { Options, Plan } from './capture';
import { browserPath, root, storage } from './environment';
import { clean, readLibrary, report, review } from './library';

process.chdir(root);
process.env['PLAYWRIGHT_BROWSERS_PATH'] = browserPath;
const { positionals, values: v } = parseArgs({
  args: process.argv.slice(2),
  allowPositionals: true,
  options: {
    help: { type: 'boolean' },
    decode: { type: 'boolean' },
    finalize: { type: 'boolean' },
    jobs: { type: 'string' },
    small: { type: 'boolean' },
    'no-review': { type: 'boolean' },
    'capture-only': { type: 'boolean' },
    list: { type: 'boolean' },
    json: { type: 'boolean' },
    port: { type: 'string' },
    days: { type: 'string' },
    pace: { type: 'string' },
    crf: { type: 'string' },
    actors: { type: 'string' },
    base: { type: 'string' },
    step: { type: 'string' },
    run: { type: 'string' },
    status: { type: 'string' },
    limit: { type: 'string' },
  },
});
const [cmd = 'coverage', ...ids] = positionals;
function number(
  value: string | undefined,
  fallback: number,
  min: number,
  max: number
) {
  const n = value === undefined ? fallback : Number(value);
  if (!Number.isInteger(n) || n < min || n > max)
    throw Error(`${`Expected an integer in ${min}` + '..'}${max}`);
  return n;
}
const port = number(v.port, 4318, 1024, 65535);
const limit = number(v.limit, 20, 1, 200);
function output(data: unknown) {
  process.stdout.write(
    (typeof data === 'string' ? data : JSON.stringify(data, null, 2)) + '\n'
  );
}
function invoke(command: string, args: string[], cwd = root) {
  execFileSync(command, args, { cwd, stdio: 'inherit' });
}
function build() {
  invoke('bun', ['run', 'build'], join(root, 'apps/review-harness-ts'));
}
function serve(specs: Scenario[]) {
  build();
  const server = review(specs, port);
  output(
    'Experience Walkthroughs  ' +
      server.url.href +
      (cmd === 'compare' ? '#compare' : '')
  );
}
async function check() {
  if (cmd === 'setup') {
    invoke('bun', ['run', 'generate:runtime']);
    invoke(join(root, 'apps/harness-ts/node_modules/.bin/playwright'), [
      'install',
      'chromium',
      '--only-shell',
    ]);
  }
  for (const bin of ['bun', 'node', 'git', 'ffmpeg', 'ffprobe', 'zip', 'unzip'])
    if (!Bun.which(bin)) throw Error('Missing executable ' + bin);
  const filters = execFileSync('ffmpeg', ['-filters'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  if (!filters.includes('drawtext')) throw Error('FFmpeg drawtext unavailable');
  if (!filters.includes(' ass '))
    throw Error('FFmpeg libass filter unavailable');
  const encoders = execFileSync('ffmpeg', ['-encoders'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  if (!encoders.includes(' libvpx '))
    throw Error('FFmpeg libvpx encoder unavailable');
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  try {
    output('Chromium ' + browser.version() + ' · ' + storage);
  } finally {
    await browser.close();
  }
  if (!v['capture-only']) build();
}
function counts(specs: Scenario[]) {
  const lib = report(specs);
  const rows = lib.coverage.filter(
    (row) =>
      (!v.status || row.status === v.status || row.review === v.status) &&
      (!ids.length ||
        ids.some((id) => row.id.includes(id) || row.feature.includes(id)))
  );
  const totals: Record<string, number> = {};
  for (const r of rows) totals[r.status] = (totals[r.status] ?? 0) + 1;
  const steps: Record<string, number> = {};
  for (const row of rows) {
    const key = row.focus?.evidence;
    if (key) steps[key] = (steps[key] ?? 0) + 1;
  }
  output({
    counts: totals,
    specifications: {
      linked: rows.filter((r) => r.cases && r.related?.length).length,
      missing: rows.filter((r) => r.cases && r.status === 'missing').length,
      unsupported: rows.filter((r) => r.cases && r.status === 'unsupported')
        .length,
      focused: rows.filter((r) => r.focus).length,
      steps,
    },
    humanApproved: rows.filter((row) => row.review === 'human-approved').length,
    issues: lib.problems.slice(0, 5),
    file: join(storage, 'coverage.json'),
    rows: rows
      .slice(0, limit)
      .map((r) => (v.json ? r : [r.id, r.status, r.reason.slice(0, 100)])),
  });
}
function inspect(specs: Scenario[]) {
  const lib = readLibrary(specs);
  const m = lib.runs.find(
    (r) =>
      (!v.run || v.run === r.run) && (!ids.length || r.scenario.id === ids[0])
  );
  if (!m) throw Error('No matching execution');
  const step = m.timeline.find((s) => s.id === v.step);
  if (v.step && !step) throw Error('No such step');
  const decoding = v.decode ? decodeVideos(join(storage, m.run), m) : undefined;
  if (decoding?.failed.length) process.exitCode = 1;
  output({
    schema: 1,
    run: m.run,
    status: m.status,
    dir: join(storage, m.run),
    contact: m.contact,
    checkpoints: m.timeline.reduce((sum, s) => sum + s.shots.length, 0),
    checks: m.timeline.reduce((sum, s) => sum + s.checks.length, 0),
    media: m.media,
    decoding,
    steps: step
      ? undefined
      : m.timeline.slice(0, limit).map((s) => [s.id, s.start, s.passed]),
    step,
    diagnostics: m.diagnostics
      .filter((d) =>
        v.step ? d.step === v.step : !['request', 'console'].includes(d.kind)
      )
      .slice(0, limit),
    traces: m.traces,
  });
}
async function execute(plans: Plan[]) {
  const opts = {
    pace: number(v.pace, 1100, 0, 15000),
    crf: number(v.crf, 21, 0, 51),
    small: v.small ?? false,
  };
  const jobs = number(v.jobs, 1, 1, 3);
  if (jobs > 1)
    return workers(
      plans.map((p) => p.spec.id),
      jobs,
      { ...opts, actors: v.actors }
    );
  const { run } = await import('./capture');
  let failed = false;
  for (const plan of plans) {
    const spec = plan.spec;
    if (v.actors && spec.id === 'crowd') {
      for (let i = 3; i < number(v.actors, 3, 3, names.length); i++)
        spec.actors.push({
          id: String.fromCharCode(65 + i),
          name: names[i] ?? 'Guest',
          role: 'Additional guest',
        });
    }
    output('Recording ' + spec.id);
    const m = await run(plan, opts);
    if (m.status !== 'verified') failed = true;
  }
  return failed;
}
function selection(specs: Scenario[]) {
  return select(
    specs,
    cmd === 'run' && v.list && !ids.length ? 'all' : cmd,
    ids,
    cmd === 'changed' ? changes(v.base) : []
  );
}
async function record(plans: Plan[], specs: Scenario[]) {
  if (v.finalize && cmd === 'run') {
    const run = readLibrary(specs).runs.find((m) => m.run === v.run);
    if (!run) throw Error('Specify --run for an interrupted execution');
    const { finalizeInterrupted } = await import('./capture');
    await finalizeInterrupted(run);
    report(specs);
    inspect(specs);
    return;
  }
  const chosen = selection(specs);
  if (v.list) {
    output(chosen.map((s) => (v.json ? s : s.id)));
    return;
  }
  if (!chosen.length) {
    output('No affected journeys');
    return;
  }
  const failed = await execute(plans.filter((p) => chosen.includes(p.spec)));
  report(specs);
  if (failed) process.exitCode = 1;
  if (cmd === 'all' && !v['no-review'] && !v['capture-only']) serve(specs);
}
async function main() {
  if (v.help) {
    const { commands, sections } = await import(
      '@pkgs/experience-harness-ts/guide'
    );
    output({
      schema: 1,
      setup: 'bun run walkthrough:setup',
      start: 'bun run walkthrough:all',
      url: 'http://127.0.0.1:4318/',
      commands,
      sections,
    });
    return;
  }
  if (cmd === 'doctor' || cmd === 'setup') return check();
  const { plans } = await import('./plans');
  const specs = plans.map((p) => p.spec);
  switch (cmd) {
    case 'review':
    case 'compare': {
      serve(specs);
      return;
    }
    case 'clean': {
      clean(
        readLibrary(specs),
        number(v.days, 30, 1, 36500),
        (await import('@libs/walkthrough-harness-ts/director')).calendar()
      );
      return;
    }
    case 'coverage': {
      counts(specs);
      return;
    }
    case 'inspect': {
      inspect(specs);
      return;
    }
    default:
      return record(plans, specs);
  }
}
await main();

export async function workers(
  ids: string[],
  jobs: number,
  options: Options & { actors: string | undefined }
) {
  const extra = [`--pace=${options.pace}`, `--crf=${options.crf}`];
  if (options.small) extra.push('--small');
  if (options.actors) extra.push('--actors=' + options.actors);
  const work = Array.from({ length: Math.min(jobs, ids.length) }, (_, i) =>
    ids.filter((_, j) => j % jobs === i)
  );
  const results = await Promise.all(
    work.map(
      (group) =>
        new Promise<boolean>((resolve, reject) => {
          const child = spawn(
            'bun',
            [
              'apps/harness-ts/scripts/walkthroughs/cli.ts',
              'run',
              ...group,
              ...extra,
            ],
            { stdio: 'inherit' }
          );
          child.on('error', reject);
          child.on('exit', (code) => resolve(code !== 0));
        })
    )
  );
  return results.some(Boolean);
}
