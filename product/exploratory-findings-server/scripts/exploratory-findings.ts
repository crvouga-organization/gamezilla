#!/usr/bin/env bun
// @io-wall-ok filesystem process environment
import { appendFileSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { wallClock } from '@platform/clock-shared/wall';
import { fileFindings, filingSummary } from '../src/file-findings';
import { EXPLORATORY_LABELS } from '../src/finding-labels';
import { readFindingsFile } from '../src/findings-file';
import { GitHubRateLimited, ghAccess } from '../src/gh-command';
import { ensureLabels, githubIssueTracker } from '../src/github-issue-tracker';
import {
  readEvidenceFile,
  resolutionSummary,
  resolveFindings,
} from '../src/resolve-findings';

const USAGE = `Publishes exploratory findings as GitHub issues. Needs GITHUB_REPOSITORY and a token that may write issues.

  exploratory-findings.ts file <findings.json> [--self-test]
  exploratory-findings.ts resolve <evidence.json>…
`;

type Request = {
  readonly repository: string;
} & (
  | {
      readonly command: 'file';
      readonly path: string;
      readonly selfTest: boolean;
    }
  | { readonly command: 'resolve'; readonly paths: readonly string[] }
);

function readRequest(): Request {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { 'self-test': { type: 'boolean', default: false } },
  });
  const [command, ...paths] = positionals;
  const [path] = paths;
  const repository = process.env['GITHUB_REPOSITORY'];
  if (path === undefined || repository === undefined) throw new Error(USAGE);
  if (command === 'resolve') return { command, paths, repository };
  if (command !== 'file' || paths.length > 1) throw new Error(USAGE);
  return { command, path, selfTest: values['self-test'], repository };
}

function contentOf(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}

async function publish(request: Request): Promise<string> {
  const access = ghAccess(request.repository);
  const tracker = githubIssueTracker(access);
  const labels = await ensureLabels(access, EXPLORATORY_LABELS);
  if (request.command === 'resolve') {
    const summaries: string[] = [];
    for (const file of request.paths.map(contentOf).map(readEvidenceFile))
      summaries.push(resolutionSummary(await resolveFindings(tracker, file)));
    return summaries.join('\n');
  }
  const file = readFindingsFile(contentOf(request.path));
  return filingSummary(
    await fileFindings(tracker, {
      file,
      labels,
      selfTest: request.selfTest,
      moment: {
        sha: file.run.sha,
        time: new Date(wallClock.now()).toISOString(),
        by: 'Exploratory Testing',
      },
    })
  );
}

try {
  const summary = await publish(readRequest());
  process.stdout.write(summary);
  const page = process.env['GITHUB_STEP_SUMMARY'];
  if (page !== undefined) appendFileSync(page, summary);
} catch (error) {
  if (!(error instanceof GitHubRateLimited)) throw error;
  process.stdout.write(
    `::warning title=Exploratory findings::${error.message} The next run continues.\n`
  );
}
