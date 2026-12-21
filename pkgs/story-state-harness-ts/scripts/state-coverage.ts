// @io-wall-ok process environment
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { runStateCoverage } from '../src/state-run';
import { buildChecksStorybook, CHECKS_STORYBOOK } from './checks-storybook';
import { STATE_EXCLUSIONS } from './state-exclusions';

const root = resolve(import.meta.dirname, '../../..');
const { values } = parseArgs({
  options: {
    'storybook-dir': {
      type: 'string',
      default: CHECKS_STORYBOOK,
    },
    out: { type: 'string', default: join(root, '.cache/state-coverage.json') },
    pattern: { type: 'string' },
    path: { type: 'string', multiple: true },
    concurrency: { type: 'string' },
    build: { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  },
});
if (values.help) {
  process.stdout.write(`Which UI states have no story?

Runs every libs story under V8 coverage and lists each design-system element in
product code that none of them drew. Exits 1 while any is left.

  --build               build the lean Storybook first
  --path <prefix>       only these files and the stories beside them; repeatable
  --pattern <regex>     only stories whose key matches
  --storybook-dir <dir> read, or build into, this directory
  --concurrency <n>     browsers
  --out <file>          JSON report
`);
  process.exit(0);
}
const directory = resolve(values['storybook-dir']);
if (values.build) await buildChecksStorybook(directory);
const { report, failures, stories, seconds } = await runStateCoverage({
  root,
  directory,
  out: values.out,
  pattern: values.pattern,
  paths: values.path ?? [],
  concurrency: Number(
    values.concurrency ?? Math.max(2, availableParallelism() - 2)
  ),
  chromePath: process.env['BUN_CHROME_PATH'],
  exclusions: STATE_EXCLUSIONS,
  onProgress: (done, total) => process.stderr.write(`${done}/${total}\n`),
});
const byFile = Map.groupBy(report.missing, (site) => site.path);
for (const [path, open] of byFile) {
  process.stdout.write(`${path}${open[0]?.loaded ? '' : ' (no story)'}\n`);
  for (const site of open)
    process.stdout.write(
      `  ${site.line}:${site.column} ${site.component} in ${site.owner}\n`
    );
}
for (const failure of failures) process.stdout.write(`failed ${failure}\n`);
for (const path of report.staleExclusions)
  process.stdout.write(`exclusion no longer needed: ${path}\n`);
process.stdout.write(
  `${stories} stories in ${seconds.toFixed(0)}s: ${report.drawn} of ${report.sites} places that draw UI have a story, ${report.missing.length} do not, ${report.excluded.length} are excluded with a reason, ${failures.length} stories failed\n`
);
if (report.missing.length + failures.length + report.staleExclusions.length > 0)
  process.exitCode = 1;
