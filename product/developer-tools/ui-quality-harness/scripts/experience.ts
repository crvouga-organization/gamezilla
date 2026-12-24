// @io-wall-ok filesystem process environment
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { capture } from '@product/experience-coverage-harness/experience-capture';
import {
  compareImages,
  complete,
  history,
  readHistory,
} from '@product/experience-coverage-harness/experience-evidence';
import {
  enumerateStory,
  environments,
  planExperience,
  regressions,
  unverified,
} from '@product/experience-coverage-harness/experience-plan';
import { inventory } from '@product/experience-coverage-harness/inventory';
import { storyCatalog } from '@product/experience-coverage-harness/story-catalog';
import {
  type ScreenReport,
  screenReport,
} from '@product/experience-harness/screen-report';
import { renameReplacing } from '@platform/fs-server/rename-replacing';
import { identifyBundle, verifyCapture } from './ci-size';

const root = resolve(import.meta.dir, '../../../..');
const string = { type: 'string' } as const;
const flag = { type: 'boolean' } as const;
const { values } = parseArgs({
  options: {
    policy: { ...string, default: 'smoke' },
    seed: { ...string, default: '0' },
    shard: string,
    'storybook-dir': string,
    out: string,
    key: string,
    story: string,
    list: flag,
    help: flag,
    critique: flag,
    baseline: string,
    'baseline-sha256': string,
    concurrency: { ...string, default: '4' },
  },
});
if (values.help) {
  process.stdout.write(`Experience Coverage
Build and capture with bun run experience:coverage --policy smoke
Use a configured identity. Placeholder copy fails the runtime check.

After building Storybook, run bun product/developer-tools/ui-quality-harness/scripts/experience.ts
  --list --policy sweep --seed 0    JSON inventory, gaps, profile grid and selected keys
  --story screens-games-chess-board--opening --list    All profiles for one fixture
  --key screens-games-chess-board--opening@320x568-light-iphone --out .cache/repro
  --policy full --shard 1/4         One-based shard, 1 to 16 pages via --concurrency
  --baseline DIR --baseline-sha256 HASH    Independently pinned report.json and images
  --key KEY --critique              Send a synthetic frame and accessibility context
                                    to the configured UI Quality VLM for two reviews

Register game openings in product/developer-tools/experience-coverage-harness/src/inventory.ts.
Keep game and role matrices in product/developer-tools/ui-quality-shared/src/presets.ts.
PR and merge smoke sample owners and roles plus fixed regressions. Scheduled sweep
adds each story and globals at a rotating profile plus every canonical space viewpoint.
Full adds every canonical case. Use consecutive seeds for complete profile rotation.
Smoke, explicit targets and detected dialogs run keyboard, 200% root text,
motion and resize probes.
Inspect .cache/experience-coverage/{plan,report}.json or bun run walkthrough review
under Screens. Run bun run walkthrough:run watchers --small --no-review for a
synchronized multiplayer journey. Profile rotation cannot discover missing fixtures.
`);
  process.exit(0);
}
const { policy, shard, key } = values;
if (policy !== 'smoke' && policy !== 'sweep' && policy !== 'full')
  throw Error('Expected smoke, sweep or full');
if ([shard, key, values.story].filter((s) => s !== undefined).length > 1)
  throw Error('Choose one of --key, --story or --shard');
if (values.critique && !key)
  throw Error('Use --critique with an explicit --key');
const seed = Number(values.seed);
const concurrency = Number(values.concurrency);
if (!Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 16)
  throw Error('Expected 1 to 16 browser pages');
const directory = resolve(
  values['storybook-dir'] ??
    join(root, 'product/developer-tools/storybook-harness/.cache/storybook')
);
const out = resolve(values.out ?? join(root, '.cache/experience-coverage'));
const stories = storyCatalog(
  JSON.parse(readFileSync(join(directory, 'index.json'), 'utf8'))
);
const { games, routes, gaps, exclusions } = inventory(stories);
const { all, selected, smoke, combinations } = planExperience(
  stories,
  policy,
  seed,
  shard ?? '1/1'
);
const known = new Set(all.map((state) => state.key));
for (const pin of regressions)
  if (!known.has(pin)) gaps.push('Missing regression ' + pin);
function targets() {
  const id = values.story;
  if (id !== undefined) {
    const story = stories.find((s) => s.id === id);
    if (!story) throw Error('Unknown story ' + id);
    return enumerateStory(story);
  }
  if (key === undefined) return selected;
  const base = all.find((s) => s.key === key.split('@')[0]);
  const story = stories.find((s) => s.id === base?.storyId);
  const state = story && enumerateStory(story).find((s) => s.key === key);
  if (!state) throw Error('Unknown or unsupported scenario ' + key);
  return [state];
}
const required = targets();
const targeted = key !== undefined || values.story !== undefined;
if (targeted) all.push(...required.filter((s) => !known.has(s.key)));
const plan = {
  policy: targeted ? 'targeted' : policy,
  seed,
  shard: shard ?? '1/1',
  games,
  routes,
  gaps,
  exclusions,
  stories: stories.length,
  states: all.length,
  combinations,
  outsideSelection: combinations - required.length,
  environments: {
    desktop: environments(true),
    responsive: environments(false),
  },
  required: required.map((s) => s.key),
};
if (values.list) {
  process.stdout.write(
    JSON.stringify({ ...plan, all: targeted ? required : all }) + '\n'
  );
  if (gaps.length) process.exitCode = 1;
} else {
  const bundle = identifyBundle(directory);
  const baseline = values.baseline ? resolve(values.baseline) : undefined;
  const pinned = values['baseline-sha256'];
  if (baseline || pinned) {
    if (
      !baseline ||
      baseline === out ||
      !pinned ||
      Bun.SHA256.hash(readFileSync(join(baseline, 'report.json')), 'hex') !==
        pinned
    )
      throw Error(
        'Expected a separate baseline directory and trusted report SHA-256'
      );
  }
  const previous = readHistory(out);
  const reference = baseline ? readHistory(baseline) : previous;
  const prior = new Map(reference?.rows.map((r) => [r.key, r]));
  mkdirSync(join(out, 'images'), { recursive: true });
  writeFileSync(join(out, 'plan.json'), JSON.stringify({ ...plan, ...bundle }));
  const states = shard ? required : all;
  const publish = (rows: ScreenReport['rows']) => {
    const report = screenReport.parse({
      schema: 1,
      policy: plan.policy,
      coverage: {
        seed,
        combinations,
        selected: required.length,
        stories: stories.length,
        bundle: bundle.bundleDigest,
        gaps,
      },
      revision: bundle.commit,
      generatedAt: bundle.generatedAt,
      games,
      routes,
      exclusions,
      history: history(previous),
      rows,
    });
    writeFileSync(join(out, 'report.json.tmp'), JSON.stringify(report));
    renameReplacing(join(out, 'report.json.tmp'), join(out, 'report.json'));
    return report;
  };
  publish(
    states.map((s) => ({ ...unverified(s), reason: 'Capture incomplete' }))
  );
  const interactive = targeted ? new Set(plan.required) : smoke;
  const observed = await capture({
    directory,
    out,
    selected: required,
    chrome: process.env['BUN_CHROME_PATH'],
    report: (message) => process.stderr.write(message),
    interactive,
    concurrency,
    critique: Boolean(values.critique),
  });
  for (const row of observed.values())
    await compareImages(out, row, prior.get(row.key), baseline);
  verifyCapture(bundle, directory);
  const passed = complete(required, Array.from(observed.values()), interactive);
  const report = publish(
    states.map((s) => observed.get(s.key) ?? unverified(s))
  );
  const failed = report.rows.filter(
    (r) => r.status === 'infrastructure' || r.status === 'fail'
  ).length;
  process.stdout.write(
    JSON.stringify({
      out,
      policy: report.policy,
      seed,
      stories: stories.length,
      states: all.length,
      observed: observed.size,
      failed,
      gaps,
    }) + '\n'
  );
  if (!passed || gaps.length) process.exitCode = 1;
}
