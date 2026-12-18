#!/usr/bin/env bun
// @io-wall-ok process environment

import { spawnSync } from 'node:child_process';
import type {
  CodeScanningAlert,
  PlannedIssue,
  SecretScanningAlert,
  SecurityIssue,
} from './security-alert-plan';
import {
  analysisErrorFromApi,
  codeScanningAlertFromApi,
  defaultSetupStateFromApi,
  FACTORY_READY_LABEL,
  planSecurityAlerts,
  SECURITY_ALERT_LABEL,
  secretBacklogState,
  secretScanningAlertFromApi,
} from './security-alert-plan';

type ApiResult =
  | { readonly kind: 'ok'; readonly body: string }
  | { readonly kind: 'missing' }
  | { readonly kind: 'forbidden' }
  | { readonly kind: 'failed'; readonly detail: string };

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function printLine(text: string): void {
  process.stdout.write(`${text}\n`);
}

function gh(args: readonly string[], input?: string): string {
  const run = spawnSync('gh', args, {
    encoding: 'utf8',
    input,
    maxBuffer: 20_000_000,
  });
  if (run.error !== undefined || run.status !== 0)
    throw new Error(
      `gh ${args[0] ?? ''} failed: ${(
        run.stderr || run.error?.message || String(run.status)
      ).slice(0, 200)}`
    );
  return run.stdout.trim();
}

function readApi(path: string): ApiResult {
  const run = spawnSync('gh', ['api', '--hostname', 'github.com', path], {
    encoding: 'utf8',
    maxBuffer: 20_000_000,
  });
  if (run.status === 0) return { kind: 'ok', body: run.stdout };
  const detail = (run.stderr || run.error?.message || '').slice(0, 200);
  if (detail.includes('404')) return { kind: 'missing' };
  if (detail.includes('403') || detail.includes('401'))
    return { kind: 'forbidden' };
  return { kind: 'failed', detail };
}

function repositoryOf(value: string | undefined): string {
  if (value === undefined || !/^[\w.-]+\/[\w.-]+$/.test(value))
    throw new Error('GITHUB_REPOSITORY is not an owner/name');
  return value;
}

function parseJson(body: string, label: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    throw new Error(`${label} was not valid JSON`);
  }
}

function listedIssues(
  repository: string,
  state: 'open' | 'closed'
): SecurityIssue[] {
  const parsed: unknown = parseJson(
    gh([
      'issue',
      'list',
      '--repo',
      repository,
      '--state',
      state,
      '--label',
      SECURITY_ALERT_LABEL,
      '--limit',
      '200',
      '--json',
      'number,body',
    ]) || '[]',
    'issue list'
  );
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap((entry: unknown) => {
    if (!isRecord(entry) || typeof entry['number'] !== 'number') return [];
    if (typeof entry['body'] !== 'string') return [];
    return [{ number: entry['number'], body: entry['body'] }];
  });
}

function ensureLabels(repository: string): void {
  gh([
    'label',
    'create',
    SECURITY_ALERT_LABEL,
    '--repo',
    repository,
    '--color',
    'b60205',
    '--description',
    'An open code or secret scanning alert; the factory repairs it',
    '--force',
  ]);
  gh([
    'label',
    'create',
    FACTORY_READY_LABEL,
    '--repo',
    repository,
    '--color',
    '0e8a16',
    '--description',
    'Triaged and ready for autonomous factory execution',
    '--force',
  ]);
}

function openIssue(
  repository: string,
  owner: string,
  item: PlannedIssue
): void {
  gh(
    [
      'issue',
      'create',
      '--repo',
      repository,
      '--title',
      item.title,
      '--label',
      SECURITY_ALERT_LABEL,
      '--label',
      FACTORY_READY_LABEL,
      ...(owner === '' ? [] : ['--assignee', owner]),
      '--body-file',
      '-',
    ],
    item.body
  );
}

function loadCodeAlerts(repository: string): {
  readonly available: boolean;
  readonly alerts: readonly CodeScanningAlert[];
} {
  const pages: CodeScanningAlert[] = [];
  for (let page = 1; page <= 3; page += 1) {
    const result = readApi(
      [
        `repos/${repository}/code-scanning/alerts`,
        `?state=open&per_page=100&page=${String(page)}`,
      ].join('')
    );
    if (result.kind === 'missing') return { available: false, alerts: [] };
    if (result.kind === 'forbidden' || result.kind === 'failed')
      throw new Error(
        `code scanning alerts could not be listed (${result.kind})`
      );
    const parsed = parseJson(result.body, 'code scanning alerts');
    if (!Array.isArray(parsed))
      throw new Error('code scanning alerts were not a list');
    for (const entry of parsed) {
      const alert = codeScanningAlertFromApi(entry);
      if (alert !== null) pages.push(alert);
    }
    if (parsed.length < 100) break;
  }
  return { available: true, alerts: pages };
}

function loadAnalysis(repository: string): {
  readonly state: string | null;
  readonly error: string | null;
} {
  const setup = readApi(`repos/${repository}/code-scanning/default-setup`);
  const analyses = readApi(
    `repos/${repository}/code-scanning/analyses?per_page=1`
  );
  if (setup.kind === 'failed' || analyses.kind === 'failed')
    throw new Error('CodeQL setup status could not be read');
  return {
    state:
      setup.kind === 'ok'
        ? defaultSetupStateFromApi(parseJson(setup.body, 'default setup'))
        : null,
    error:
      analyses.kind === 'ok'
        ? analysisErrorFromApi(parseJson(analyses.body, 'analyses'))
        : null,
  };
}

function loadSecrets(
  repository: string
): readonly SecretScanningAlert[] | null {
  const result = readApi(
    `repos/${repository}/secret-scanning/alerts?state=open&per_page=100`
  );
  if (result.kind === 'forbidden' || result.kind === 'missing') return null;
  if (result.kind === 'failed')
    throw new Error('secret scanning alerts could not be listed');
  const parsed = parseJson(result.body, 'secret scanning alerts');
  if (!Array.isArray(parsed))
    throw new Error('secret scanning alerts were not a list');
  return parsed.flatMap((entry) => {
    const alert = secretScanningAlertFromApi(entry);
    return alert === null ? [] : [alert];
  });
}

function sync(repository: string, owner: string): void {
  const code = loadCodeAlerts(repository);
  const analysis = code.available
    ? loadAnalysis(repository)
    : { state: null, error: null };
  const secrets = loadSecrets(repository);
  const open = listedIssues(repository, 'open');
  const closed = listedIssues(repository, 'closed');
  const plan = planSecurityAlerts({
    codeScanningAvailable: code.available,
    codeAlerts: code.alerts,
    defaultSetupState: analysis.state,
    analysisError: analysis.error,
    secretAlerts: secrets,
    secretBacklog: secretBacklogState(open, closed),
    openIssues: open,
  });
  if (plan.create.length > 0) ensureLabels(repository);
  for (const item of plan.create) openIssue(repository, owner, item);
  for (const { number, item } of plan.update)
    gh(
      [
        'issue',
        'edit',
        String(number),
        '--repo',
        repository,
        '--body-file',
        '-',
      ],
      item.body
    );
  for (const number of plan.close)
    gh([
      'issue',
      'close',
      String(number),
      '--repo',
      repository,
      '--reason',
      'completed',
      '--comment',
      'The scanning alert is no longer open.',
    ]);
  printLine(
    `security alerts: ${String(plan.create.length)} opened, ${String(
      plan.update.length
    )} updated, ${String(plan.close.length)} closed`
  );
}

function main(env: NodeJS.ProcessEnv): void {
  sync(repositoryOf(env['GITHUB_REPOSITORY']), env['CI_TRIAGE_OWNER'] ?? '');
}

if (import.meta.main) {
  try {
    main(process.env);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    printLine(`::error title=Security alerts::${message}`);
    process.exitCode = 1;
  }
}
