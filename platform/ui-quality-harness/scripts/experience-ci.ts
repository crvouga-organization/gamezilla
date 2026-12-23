// @io-wall-ok filesystem process environment
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  copyFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { complete } from '@platform/experience-coverage-harness/experience-evidence';
import {
  planExperience,
  unverified,
} from '@platform/experience-coverage-harness/experience-plan';
import { storyCatalog } from '@platform/experience-coverage-harness/story-catalog';
import {
  type ScreenReport,
  screenReport,
} from '@platform/experience-harness/screen-report';

export type ExperienceRun = {
  readonly policy: 'smoke' | 'sweep';
  readonly seed: number;
};

export function experienceRun(
  env: Readonly<Record<string, string | undefined>> = process.env
): ExperienceRun | undefined {
  if (env['GITHUB_WORKFLOW'] !== 'UI Quality') return;
  switch (env['GITHUB_EVENT_NAME']) {
    case 'pull_request':
    case 'merge_group':
      return { policy: 'smoke', seed: 0 };
    case 'schedule': {
      const seed = Number(env['GITHUB_RUN_NUMBER']);
      if (!Number.isSafeInteger(seed) || seed < 1)
        throw new Error('Missing UI exploration seed');
      return { policy: 'sweep', seed };
    }
    case 'workflow_dispatch':
      return;
    default:
      throw new Error('Unknown UI Quality event');
  }
}

const folder = 'experience-coverage';

export function experiencePlan(run: ExperienceRun, index: string) {
  const stories = storyCatalog(JSON.parse(readFileSync(index, 'utf8')));
  return planExperience(stories, run.policy, run.seed, '1/1');
}

export function captureExperience(
  run: ExperienceRun,
  shard: string,
  storybook: string,
  output: string
) {
  if (shard.startsWith('1/')) {
    mkdirSync(join(output, folder), { recursive: true });
    copyFileSync(
      join(storybook, 'index.json'),
      join(output, folder, 'index.json')
    );
  }
  execFileSync(
    process.execPath,
    [
      join(import.meta.dir, 'experience.ts'),
      '--policy',
      run.policy,
      ...(run.seed ? ['--seed', String(run.seed)] : []),
      '--shard',
      shard,
      '--storybook-dir',
      storybook,
      '--out',
      join(output, folder),
    ],
    { stdio: 'inherit' }
  );
}

type Row = ScreenReport['rows'][number];

function retainImages(
  directory: string,
  destination: string,
  rows: readonly Row[],
  retained: Set<string>
) {
  for (const { image, width, height } of rows) {
    if (!image) continue;
    const name = image + '.png';
    const source = join(directory, 'images', name);
    const png = readFileSync(source);
    if (
      createHash('sha256').update(png).digest('hex') !== image ||
      !png.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ||
      png.readUInt32BE(16) !== width ||
      png.readUInt32BE(20) !== height
    )
      throw new Error('Invalid experience image ' + image);
    if (retained.has(image)) continue;
    copyFileSync(source, join(destination, 'images', name));
    retained.add(image);
  }
}

function readExperienceShards(
  run: ExperienceRun,
  revision: string,
  shardFiles: readonly string[],
  destination: string
) {
  const retained = new Set<string>();
  return shardFiles.map((file) => {
    const directory = join(dirname(file), folder);
    const report = screenReport.parse(
      JSON.parse(readFileSync(join(directory, 'report.json'), 'utf8'))
    );
    if (report.policy !== run.policy || report.revision !== revision)
      throw new Error(
        'Experience evidence belongs to another policy or revision'
      );
    const coverage = report.coverage;
    if (
      !coverage ||
      coverage.seed !== run.seed ||
      coverage.gaps.length ||
      coverage.selected !== report.rows.length
    )
      throw new Error('Missing or incomplete experience inventory');
    retainImages(directory, destination, report.rows, retained);
    return report;
  });
}

export function mergeExperience(
  run: ExperienceRun,
  revision: string,
  shardFiles: readonly string[],
  options: { readonly outDir: string; readonly summaryFile?: string }
) {
  const { outDir, summaryFile } = options;
  const destination = join(outDir, folder);
  mkdirSync(join(destination, 'images'), { recursive: true });
  const reports = readExperienceShards(run, revision, shardFiles, destination);
  const first = reports[0];
  if (!first?.coverage) throw new Error('Missing experience reports');
  const bundle = first.coverage.bundle;
  if (reports.some((r) => r.coverage?.bundle !== bundle))
    throw new Error('Mixed experience bundles');
  const rows = reports.flatMap((report) => report.rows);
  const shardOne = shardFiles.find((path) => path.endsWith('/shard-1.json'));
  if (!shardOne) throw new Error('Missing first experience shard');
  const plan = experiencePlan(
    run,
    join(dirname(shardOne), folder, 'index.json')
  );
  const required = new Set(plan.selected.map((row) => row.key));
  const outside = plan.all
    .filter((state) => !required.has(state.key))
    .map(unverified);
  const failed = rows.filter((row) => row.status !== 'pass');
  const merged: ScreenReport = {
    ...first,
    coverage: {
      ...first.coverage,
      selected: plan.selected.length,
      combinations: plan.combinations,
    },
    rows: [...rows, ...outside],
    generatedAt:
      reports.map((report) => report.generatedAt).sort()[0] ??
      first.generatedAt,
    history: [],
  };
  writeFileSync(join(destination, 'report.json'), JSON.stringify(merged));
  const passed = complete(plan.selected, rows, plan.smoke);
  if (summaryFile)
    appendFileSync(
      summaryFile,
      '\n### Experience Coverage\n\n' +
        `Policy ${run.policy}, seed ${String(run.seed)}, ${String(rows.length)} observations, ${String(failed.length)} failed or incomplete.\n\n` +
        'Download the UI quality report for `experience-coverage/report.json` and the screenshots in `experience-coverage/images/`.\n'
    );
  if (!passed)
    throw new Error(
      'Experience Coverage failed or incomplete for ' +
        failed
          .slice(0, 10)
          .map((row) => row.key)
          .join(', ')
    );
  return { ...run, bundle, rows, all: plan.all };
}
