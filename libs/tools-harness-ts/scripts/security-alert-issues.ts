#!/usr/bin/env bun
// @io-wall-ok process environment

import { spawnSync } from 'node:child_process';

export const SECURITY_ALERT_LABEL = 'security-alert';

export const FACTORY_READY_LABEL = 'agent-ready';

/** Detectors that stay off. The factory does not queue or repair them. */
export const DISABLED_DETECTORS: readonly string[] = ['code-quality'];

const MARKER = /<!-- security-alert:([a-z]+:[a-z0-9-]+) -->/;
const MESSAGE_LIMIT = 400;

export type CodeScanningAlert = {
  readonly number: number;
  readonly ruleId: string;
  readonly severity: string;
  readonly tool: string;
  readonly path: string;
  readonly line: number;
  readonly message: string;
  readonly url: string;
};

export type SecretScanningAlert = {
  readonly number: number;
  readonly secretType: string;
  readonly path: string;
  readonly url: string;
};

export type SecurityIssue = {
  readonly number: number;
  readonly body: string;
};

export type PlannedIssue = {
  readonly key: string;
  readonly title: string;
  readonly body: string;
};

export type SecurityPlan = {
  readonly create: readonly PlannedIssue[];
  readonly update: readonly {
    readonly number: number;
    readonly item: PlannedIssue;
  }[];
  readonly close: readonly number[];
};

export type SecurityAlertInput = {
  readonly codeScanningAvailable: boolean;
  readonly codeAlerts: readonly CodeScanningAlert[];
  readonly defaultSetupState: string | null;
  readonly analysisError: string | null;
  readonly secretAlerts: readonly SecretScanningAlert[] | null;
  readonly secretBacklog: 'absent' | 'open' | 'closed';
  readonly openIssues: readonly SecurityIssue[];
};

function isRecord(
  value: unknown
): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() !== ''
    ? value.trim()
    : fallback;
}

function clip(value: string): string {
  const flat = value.replace(/\s+/g, ' ').trim();
  return flat.length <= MESSAGE_LIMIT
    ? flat
    : `${flat.slice(0, MESSAGE_LIMIT)}...`;
}

export function detectorKey(tool: string): string {
  return tool.trim().toLowerCase().replaceAll(/\s+/g, '-');
}

export function isDisabledDetector(tool: string): boolean {
  return DISABLED_DETECTORS.includes(detectorKey(tool));
}

export function securityAlertKey(body: string): string | null {
  return MARKER.exec(body)?.[1] ?? null;
}

function marker(key: string): string {
  return `<!-- security-alert:${key} -->`;
}

function factoryClose(key: string): string {
  return [
    marker(key),
    '',
    'The software factory owns this.',
    'Open one pull request and enable auto-merge.',
    'Do not wait for a person. Required reviews are zero.',
    'Do not dismiss the alert or weaken a security check to clear it.',
    'Do not enable code quality.',
  ].join('\n');
}

export function codeScanningAlertFromApi(
  value: unknown
): CodeScanningAlert | null {
  if (!isRecord(value) || typeof value['number'] !== 'number') return null;
  const rule = isRecord(value['rule']) ? value['rule'] : null;
  const tool = isRecord(value['tool']) ? value['tool'] : null;
  const instance = isRecord(value['most_recent_instance'])
    ? value['most_recent_instance']
    : null;
  const message = instance !== null && isRecord(instance['message'])
    ? instance['message']
    : null;
  const location = instance !== null && isRecord(instance['location'])
    ? instance['location']
    : null;
  const ruleId = rule === null ? '' : text(rule['id'], '');
  const url = text(value['html_url'], '');
  if (ruleId === '' || url === '') return null;
  const toolName = tool === null ? '' : text(tool['name'], '');
  if (isDisabledDetector(toolName)) return null;
  const severity =
    rule === null
      ? 'unknown'
      : text(
          rule['security_severity_level'],
          text(rule['severity'], 'unknown')
        );
  return {
    number: value['number'],
    ruleId,
    severity,
    tool: toolName,
    path:
      location === null ? 'unknown' : text(location['path'], 'unknown'),
    line:
      location !== null && typeof location['start_line'] === 'number'
        ? location['start_line']
        : 0,
    message: message === null ? '' : clip(text(message['text'], '')),
    url,
  };
}

export function secretScanningAlertFromApi(
  value: unknown
): SecretScanningAlert | null {
  if (!isRecord(value) || typeof value['number'] !== 'number') return null;
  const secretType = text(
    value['secret_type_display_name'],
    text(value['secret_type'], 'secret')
  );
  const url = text(value['html_url'], '');
  if (url === '') return null;
  return {
    number: value['number'],
    secretType,
    path: 'see the alert',
    url,
  };
}

export function analysisErrorFromApi(value: unknown): string | null {
  if (!Array.isArray(value)) return null;
  const first = value[0];
  if (!isRecord(first) || typeof first['error'] !== 'string') return null;
  const error = first['error'].trim();
  return error === '' ? null : clip(error);
}

export function defaultSetupStateFromApi(value: unknown): string | null {
  if (!isRecord(value) || typeof value['state'] !== 'string') return null;
  return value['state'];
}

export function codeqlSetupError(input: {
  readonly defaultSetupState: string | null;
  readonly analysisError: string | null;
}): string | null {
  if (input.defaultSetupState === 'not-configured') return null;
  const error = input.analysisError?.trim() ?? '';
  return error === '' ? null : error;
}

function codeIssue(alert: CodeScanningAlert): PlannedIssue {
  const key = `code:${String(alert.number)}`;
  const where =
    alert.line === 0 ? alert.path : `${alert.path}:${String(alert.line)}`;
  return {
    key,
    title: `Code scanning ${alert.ruleId} at ${alert.path}`,
    body: [
      factoryClose(key),
      '',
      `Code scanning alert #${String(alert.number)} is open.`,
      `Rule \`${alert.ruleId}\` (${alert.severity}) at \`${where}\`.`,
      '',
      alert.url,
      '',
      alert.message,
      '',
      'Fix the finding in the product and add a regression test.',
    ].join('\n'),
  };
}

function setupIssue(error: string): PlannedIssue {
  return {
    key: 'codeql:setup',
    title: 'CodeQL default setup is reporting errors',
    body: [
      factoryClose('codeql:setup'),
      '',
      'CodeQL default setup is reporting an error:',
      '',
      error,
      '',
      'Repair the configuration so analysis completes.',
      'If default setup cannot run here, set its state to not-configured',
      'only after each open code-scanning alert has its own factory issue.',
      'Code quality stays disabled.',
    ].join('\n'),
  };
}

function secretIssue(alert: SecretScanningAlert): PlannedIssue {
  const key = `secret:${String(alert.number)}`;
  return {
    key,
    title: `Secret scanning ${alert.secretType} alert #${String(alert.number)}`,
    body: [
      factoryClose(key),
      '',
      `Secret scanning alert #${String(alert.number)} (${alert.secretType}).`,
      '',
      alert.url,
      '',
      'Remove the committed secret from the tree and merge.',
      'Do not print the secret value.',
      'Name the system to rotate in the pull request without the value.',
    ].join('\n'),
  };
}

function backlogIssue(): PlannedIssue {
  return {
    key: 'secret:backlog',
    title: 'Open secret scanning alerts need a factory fix',
    body: [
      factoryClose('secret:backlog'),
      '',
      'Open secret scanning alerts are not readable by the workflow token.',
      'List them, remove each committed secret from the tree, and merge.',
      'Do not print secret values.',
      'Do not dismiss a provider or generic secret.',
      'Close this issue only when the open secret-scanning count is zero.',
      'Code quality stays disabled.',
    ].join('\n'),
  };
}

export function planSecurityAlerts(input: SecurityAlertInput): SecurityPlan {
  const wanted: PlannedIssue[] = [];
  if (input.codeScanningAvailable) {
    for (const alert of input.codeAlerts) wanted.push(codeIssue(alert));
    const setup = codeqlSetupError(input);
    if (setup !== null) wanted.push(setupIssue(setup));
  }
  if (input.secretAlerts !== null) {
    for (const alert of input.secretAlerts) wanted.push(secretIssue(alert));
  } else if (input.secretBacklog === 'absent') wanted.push(backlogIssue());
  const wantedByKey = new Map(wanted.map((item) => [item.key, item]));
  const openByKey = new Map(
    input.openIssues.flatMap((issue) => {
      const key = securityAlertKey(issue.body);
      return key === null ? [] : [[key, issue] as const];
    })
  );
  const create = wanted.filter((item) => !openByKey.has(item.key));
  const update = wanted.flatMap((item) => {
    const issue = openByKey.get(item.key);
    if (issue === undefined || issue.body.trim() === item.body.trim())
      return [];
    return [{ number: issue.number, item }];
  });
  const close = input.openIssues.flatMap((issue) => {
    const key = securityAlertKey(issue.body);
    if (key === null || wantedByKey.has(key)) return [];
    const codeKey = key.startsWith('code:') || key === 'codeql:setup';
    const secretKey = key.startsWith('secret:');
    if (codeKey && input.codeScanningAvailable) return [issue.number];
    if (secretKey && input.secretAlerts !== null) return [issue.number];
    return [];
  });
  return { create, update, close };
}

export function secretBacklogState(
  open: readonly SecurityIssue[],
  closed: readonly SecurityIssue[]
): 'absent' | 'open' | 'closed' {
  const matches = (issue: SecurityIssue) =>
    securityAlertKey(issue.body) === 'secret:backlog';
  if (open.some(matches)) return 'open';
  if (closed.some(matches)) return 'closed';
  return 'absent';
}

type ApiResult =
  | { readonly kind: 'ok'; readonly body: string }
  | { readonly kind: 'missing' }
  | { readonly kind: 'forbidden' }
  | { readonly kind: 'failed'; readonly detail: string };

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
        run.stderr ||
        run.error?.message ||
        String(run.status)
      ).slice(0, 200)}`
    );
  return run.stdout.trim();
}

function readApi(path: string): ApiResult {
  const run = spawnSync(
    'gh',
    ['api', '--hostname', 'github.com', path],
    { encoding: 'utf8', maxBuffer: 20_000_000 }
  );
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
