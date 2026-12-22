#!/usr/bin/env bun
// @io-wall-ok filesystem process environment
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { ghAccess } from '@libs/exploratory-findings-server-ts/gh-command';
import { githubIssueTracker } from '@libs/exploratory-findings-server-ts/github-issue-tracker';
import { parsePublishedFinding } from '@libs/exploratory-findings-server-ts/published-finding';
import { evidenceFile } from '@libs/exploratory-findings-server-ts/resolve-findings';
import type { TrackedFinding } from '@libs/exploratory-findings-server-ts/tracked-finding';
import { trackedFindings } from '@libs/exploratory-findings-server-ts/tracked-finding';
import {
  currentCommit,
  originRepository,
} from '@libs/scenario-player-harness-ts/checkout';
import { wallClock } from '@pkgs/clock-shared-ts/wall';
import {
  FIDELITIES,
  fidelityNamed,
} from '@pkgs/deterministic-scenario-shared-ts/taxonomy';
import { fileRegressionCase } from '../src/case-files';
import { playEach } from '../src/play-each';
import type { PromotableFinding } from '../src/promoted-case';
import { promotedCase } from '../src/promoted-case';
import type { CorpusVerdict } from '../src/regression-corpus';
import { regressionCorpus, replayCorpus } from '../src/regression-corpus';
import {
  awaitsEvidence,
  counterexamplePlays,
  evidenceFor,
} from '../src/replay-evidence';

const USAGE = `Regression testing: keeps defects that were found from returning.

  bun run --silent regression run                 replay every regression case; exits with 1 when one does not hold
      [--fidelity ${FIDELITIES.join('|')}]
  bun run --silent regression promote --id <short-name> (--issue <n> | --finding <file>)
      [--summary "<what was wrong>"]              keep the counterexample of a finding as a regression case
  bun run --silent regression verify --out <file> replay the counterexamples of every tracked finding on this commit
                                                  (used by regression-testing.yml)
`;

const OPTIONS = {
  id: { type: 'string' },
  issue: { type: 'string' },
  finding: { type: 'string' },
  summary: { type: 'string' },
  fidelity: { type: 'string' },
  out: { type: 'string' },
} as const;

type Values = ReturnType<
  typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true }>
>['values'];

function print(text: string): void {
  process.stdout.write(`${text}\n`);
}

function summarize(markdown: string): void {
  print(markdown);
  const page = process.env['GITHUB_STEP_SUMMARY'];
  if (page !== undefined && page !== '') appendFileSync(page, `${markdown}\n`);
}

async function findings(): Promise<readonly TrackedFinding[]> {
  const access = ghAccess(
    process.env['GITHUB_REPOSITORY'] ?? originRepository()
  );
  return trackedFindings(await githubIssueTracker(access).list()).findings;
}

function corpusSummary(verdicts: readonly CorpusVerdict[]): string {
  const broken = verdicts.filter(({ status }) => status !== 'holds');
  return [
    '### Regression corpus',
    '',
    `- ${String(verdicts.length - broken.length)} of ${String(verdicts.length)} known defects stay fixed`,
    ...broken.map(
      ({ id, status, detail }) => `- **${id}** ${status}: ${detail}`
    ),
    '',
  ].join('\n');
}

async function run({ fidelity }: Values): Promise<number> {
  const verdicts = await replayCorpus(
    regressionCorpus(),
    fidelity === undefined ? null : fidelityNamed(fidelity)
  );
  summarize(corpusSummary(verdicts));
  return verdicts.every(({ status }) => status === 'holds') ? 0 : 1;
}

async function promotable({
  issue,
  finding,
}: Values): Promise<PromotableFinding & { readonly title: string }> {
  if (finding !== undefined) {
    const { replay, report } = parsePublishedFinding(
      JSON.parse(readFileSync(finding, 'utf8'))
    );
    return {
      replay,
      invariant: report.failure.invariant,
      issue: null,
      foundAt: report.provenance.sha,
      title: '',
    };
  }
  const tracked = (await findings()).find(
    (known) => String(known.issue.number) === issue
  );
  const replay = tracked?.record.replay ?? null;
  if (tracked === undefined || replay === null)
    throw new Error(`#${String(issue)} holds no recorded counterexample`);
  return {
    replay,
    invariant: tracked.record.invariant,
    issue: tracked.issue.number,
    foundAt: tracked.record.discovery.sha,
    title: tracked.issue.title,
  };
}

async function promote(values: Values): Promise<number> {
  const { id } = values;
  if (id === undefined || (values.issue ?? values.finding) === undefined)
    throw new Error(USAGE);
  const { title, ...finding } = await promotable(values);
  const [played] = await playEach([
    { key: id, replay: finding.replay, fidelity: null, subject: finding },
  ]);
  if (played === undefined) throw new Error('the recording was not played');
  const regression = promotedCase(
    finding,
    { id, summary: values.summary ?? title },
    played.replayed
  );
  for (const path of fileRegressionCase(regression)) print(`wrote ${path}`);
  print(
    played.replayed.verdict === 'passes'
      ? 'the case holds in this checkout'
      : 'the case still fails in this checkout, so the defect is not fixed here yet'
  );
  return 0;
}

async function verify({ out }: Values): Promise<number> {
  if (out === undefined) throw new Error(USAGE);
  const waiting = (await findings()).filter(awaitsEvidence);
  const verdicts = await replayCorpus(regressionCorpus(), null);
  const played = await playEach(counterexamplePlays(waiting));
  const evidence = waiting.map((finding) =>
    evidenceFor(
      finding,
      played.flatMap(({ subject, replayed }) =>
        subject === finding ? [replayed] : []
      ),
      verdicts
    )
  );
  const { env } = process;
  const content = evidenceFile({
    sha: currentCommit(),
    at: new Date(wallClock.now()).toISOString(),
    url: `https://github.com/${env['GITHUB_REPOSITORY'] ?? 'local/run'}/actions/runs/${env['GITHUB_RUN_ID'] ?? '0'}`,
    evidence,
  });
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(content));
  summarize(corpusSummary(verdicts));
  summarize(
    [
      '### Counterexamples of tracked findings',
      '',
      ...evidence.map(
        ({ number, replay, detail }) =>
          `- #${String(number)} ${replay}: ${detail.replaceAll('\n', ' ')}`
      ),
      '',
    ].join('\n')
  );
  return verdicts.every(({ status }) => status === 'holds') ? 0 : 1;
}

async function start(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: OPTIONS,
  });
  switch (positionals[0]) {
    case 'run':
      return run(values);
    case 'promote':
      return promote(values);
    case 'verify':
      return verify(values);
    default:
      print(USAGE);
      return 0;
  }
}

process.exitCode = await start();
