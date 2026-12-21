// @io-wall-ok process environment
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { runTriage } from '../src/triage-run';
import { buildChecksStorybook, CHECKS_STORYBOOK } from './checks-storybook';

const root = resolve(import.meta.dirname, '../../..');
const { values } = parseArgs({
  options: {
    'storybook-dir': {
      type: 'string',
      default: CHECKS_STORYBOOK,
    },
    out: { type: 'string', default: join(root, '.cache/ux-triage') },
    scope: { type: 'string', default: 'screens' },
    pattern: { type: 'string' },
    concurrency: { type: 'string' },
    images: { type: 'boolean', default: false },
    shard: { type: 'string' },
    build: { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  },
});
if (values.help) {
  process.stdout.write(`Which screens need a look first?

Checks every screen against published UX guidelines and Stage 1, without the
CLIP model, and ranks them. A screen whose code has not changed is not rendered
again. Reads: triage.json, worst first.

  --build               build the lean Storybook first
  --scope screens|all   default screens
  --pattern <regex>     only stories whose key matches
  --images              keep a screenshot of each screen
  --shard <i/n>         one part of n
  --concurrency <n>     browsers
  --storybook-dir <dir> read, or build into, this directory
  --out <dir>
`);
  process.exit(0);
}
const directory = resolve(values['storybook-dir']);
if (values.build) await buildChecksStorybook(directory);
const [shard = 1, shards = 1] = (values.shard ?? '1/1').split('/').map(Number);
const concurrency = Math.max(
  1,
  Number(values.concurrency ?? Math.max(2, availableParallelism() - 4))
);
const { rows, reused, seconds } = await runTriage({
  root,
  directory,
  out: values.out,
  scope: values.scope === 'all' ? 'all' : 'screens',
  pattern: values.pattern,
  concurrency,
  images: values.images,
  shard: [shard, shards],
  sharded: values.shard !== undefined,
  chromePath: process.env['BUN_CHROME_PATH'],
});
const counts = new Map<string, number>();
for (const row of rows)
  for (const rule of new Set(
    [...row.findings, ...row.violations].map((finding) => finding.rule)
  ))
    counts.set(rule, (counts.get(rule) ?? 0) + 1);
process.stdout.write(
  `${rows.length} screens in ${seconds.toFixed(1)}s (${(rows.length / seconds).toFixed(1)}/s, ${concurrency} browsers), ${reused} unchanged, ${rows.filter((row) => row.error).length} errors\n${[
    ...counts,
  ]
    .sort((a, b) => b[1] - a[1])
    .map(([rule, count]) => `${String(count).padStart(5)} ${rule}`)
    .join('\n')}\n`
);
