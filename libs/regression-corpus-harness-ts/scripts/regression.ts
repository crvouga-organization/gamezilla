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
import {
  readTrackedFile,
  trackedFile,
} from '@libs/exploratory-findings-server-ts/issue-tracker';
import { parsePublishedFinding } from '@libs/exploratory-findings-server-ts/published-finding';
import { evidenceFile } from '@libs/exploratory-findings-server-ts/resolve-findings';
import type { TrackedFinding } from '@libs/exploratory-findings-server-ts/tracked-finding';
import { trackedFindings } from '@libs/exploratory-findings-server-ts/tracked-finding';
import {
  currentCommit,
  originRepository,
} from '@libs/scenario-player-harness-ts/checkout';
import { whyNoStack } from '@libs/scenario-player-harness-ts/plain-environment';
import { wallClock } from '@pkgs/clock-shared-ts/wall';
import {
  FIDELITIES,
  fidelityNamed,
} from '@pkgs/deterministic-scenario-shared-ts/taxonomy';
import { fileRegressionCase } from '../src/case-files';
import { gatheredEvidence } from '../src/gathered-evidence';
import { playEach } from '../src/play-each';
import type { PromotableFinding } from '../src/promoted-case';
import { promotedCase } from '../src/promoted-case';
import { regressionCorpus, replayCorpus } from '../src/regression-corpus';
import {
  corpusSummary,
  evidenceSummary,
  exitCodeFor,
} from '../src/regression-summary';
import { recordedAt, replayBatches } from '../src/replay-batches';
import { awaitsEvidence } from '../src/replay-evidence';

const USAGE = `Regression testing: keeps defects that were found from returning.

  bun run --silent regression run                 replay the regression cases; exits with 1 when one does not hold
  bun run --silent regression promote --id <short-name> (--issue <n> | --finding <file>)
      [--summary "<what was wrong>"]              keep the counterexample of a finding as a regression case
  bun run --silent regression tracked --out <file>
                                                  read the findings on GitHub that still wait for evidence
  bun run --silent regression verify --tracked <file> --out <file>
                                                  replay their counterexamples and every regression case on this
                                                  commit, without access to GitHub (used by regression-testing.yml)

run and verify play what was recorded in-process. What was recorded in a real browser needs a real local stack:
  bun run on-stack bun run --silent regression run --fidelity localhost
`;

const HOUR_MS = 3_600_000;
const LONGEST_MS = 25 * 60_000;
const CANNOT_RUN = 2;

const OPTIONS = {
  id: { type: 'string' },
  issue: { type: 'string' },
  finding: { type: 'string' },
  summary: { type: 'string' },
  fidelity: { type: 'string', default: FIDELITIES[0] },
  tracked: { type: 'string' },
  out: { type: 'string' },
} as const;

type Values = ReturnType<
  typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true }>
>['values'];

function print(text: string): void {
  process.stdout.write(`${text}\n`);
}

function keep(path: string, content: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(content));
}

function appendTo(variable: string, text: string): void {
  const path = process.env[variable];
  if (path !== undefined && path !== '') appendFileSync(path, `${text}\n`);
}

function summarize(markdown: string): void {
  print(markdown);
  appendTo('GITHUB_STEP_SUMMARY', markdown);
}

async function findings(): Promise<readonly TrackedFinding[]> {
  const access = ghAccess(
    process.env['GITHUB_REPOSITORY'] ?? originRepository()
  );
  return trackedFindings(await githubIssueTracker(access).list()).findings;
}

async function run(values: Values): Promise<number> {
  const fidelity = fidelityNamed(values.fidelity);
  const verdicts = await replayCorpus(
    recordedAt(fidelity, regressionCorpus()),
    fidelity
  );
  summarize(corpusSummary(verdicts, fidelity));
  return exitCodeFor(verdicts);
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

async function tracked({ out }: Values): Promise<number> {
  if (out === undefined) throw new Error(USAGE);
  const waiting = (await findings()).filter(awaitsEvidence);
  keep(out, trackedFile(waiting.map(({ issue }) => issue)));
  print(`${String(waiting.length)} tracked findings wait for evidence`);
  return 0;
}

async function verify(values: Values): Promise<number> {
  const { out, tracked: waiting, fidelity: named } = values;
  if (out === undefined || waiting === undefined) throw new Error(USAGE);
  const fidelity = fidelityNamed(named);
  const obstacle = fidelity === 'localhost' ? whyNoStack() : null;
  if (obstacle !== null) {
    print(obstacle);
    return CANNOT_RUN;
  }
  const now = wallClock.now();
  const work = {
    findings: trackedFindings(
      readTrackedFile(JSON.parse(readFileSync(waiting, 'utf8')))
    ).findings,
    corpus: regressionCorpus(),
    turn: Math.floor(now / HOUR_MS),
  };
  const { evidence, unanswered, verdicts } = await gatheredEvidence(
    replayBatches(fidelity, work),
    { fidelity, clock: wallClock, longestMs: LONGEST_MS }
  );
  const { env } = process;
  const content = evidenceFile({
    sha: currentCommit(),
    at: new Date(now).toISOString(),
    url: `https://github.com/${env['GITHUB_REPOSITORY'] ?? 'local/run'}/actions/runs/${env['GITHUB_RUN_ID'] ?? '0'}`,
    evidence: [...evidence],
  });
  keep(out, content);
  appendTo(
    'GITHUB_OUTPUT',
    `localhost=${String(replayBatches('localhost', work).length > 0)}`
  );
  summarize(corpusSummary(verdicts, fidelity));
  summarize(evidenceSummary(evidence, unanswered));
  return exitCodeFor(verdicts);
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
    case 'tracked':
      return tracked(values);
    case 'verify':
      return verify(values);
    default:
      print(USAGE);
      return 0;
  }
}

process.exitCode = await start();
