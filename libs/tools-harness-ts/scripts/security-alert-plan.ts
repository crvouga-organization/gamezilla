const MESSAGE_LIMIT = 400;

const MARKER = /<!-- security-alert:([a-z]+:[a-z0-9-]+) -->/;

export const SECURITY_ALERT_LABEL = 'security-alert';

export const FACTORY_READY_LABEL = 'agent-ready';

export const DISABLED_DETECTORS: readonly string[] = ['code-quality'];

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

type JsonRecord = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is JsonRecord {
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

function detectorKey(tool: string): string {
  return tool.trim().toLowerCase().replaceAll(/\s+/g, '-');
}

function isDisabledDetector(tool: string): boolean {
  return DISABLED_DETECTORS.includes(detectorKey(tool));
}

function securityAlertKey(body: string): string | null {
  return MARKER.exec(body)?.[1] ?? null;
}

function marker(key: string): string {
  return `<!-- security-alert:${key} -->`;
}

function childRecord(value: JsonRecord | null, key: string): JsonRecord | null {
  if (value === null) return null;
  const child = value[key];
  return isRecord(child) ? child : null;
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

function codeAlertBody(input: {
  readonly number: number;
  readonly rule: JsonRecord | null;
  readonly toolName: string;
  readonly message: JsonRecord | null;
  readonly location: JsonRecord | null;
  readonly ruleId: string;
  readonly url: string;
}): CodeScanningAlert {
  const severity =
    input.rule === null
      ? 'unknown'
      : text(
          input.rule['security_severity_level'],
          text(input.rule['severity'], 'unknown')
        );
  const line =
    input.location !== null && typeof input.location['start_line'] === 'number'
      ? input.location['start_line']
      : 0;
  const path =
    input.location === null
      ? 'unknown'
      : text(input.location['path'], 'unknown');
  const message =
    input.message === null ? '' : clip(text(input.message['text'], ''));
  return {
    number: input.number,
    ruleId: input.ruleId,
    severity,
    tool: input.toolName,
    path,
    line,
    message,
    url: input.url,
  };
}

export function codeScanningAlertFromApi(
  value: unknown
): CodeScanningAlert | null {
  if (!isRecord(value) || typeof value['number'] !== 'number') return null;
  const rule = childRecord(value, 'rule');
  const tool = childRecord(value, 'tool');
  const instance = childRecord(value, 'most_recent_instance');
  const ruleId = rule === null ? '' : text(rule['id'], '');
  const url = text(value['html_url'], '');
  if (ruleId === '' || url === '') return null;
  const toolName = tool === null ? '' : text(tool['name'], '');
  if (isDisabledDetector(toolName)) return null;
  return codeAlertBody({
    number: value['number'],
    rule,
    toolName,
    message: childRecord(instance, 'message'),
    location: childRecord(instance, 'location'),
    ruleId,
    url,
  });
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

function appendCodeIssues(
  wanted: PlannedIssue[],
  input: SecurityAlertInput
): void {
  for (const alert of input.codeAlerts) wanted.push(codeIssue(alert));
  const setup = codeqlSetupError(input);
  if (setup !== null) wanted.push(setupIssue(setup));
}

function appendSecretIssues(
  wanted: PlannedIssue[],
  input: SecurityAlertInput
): void {
  if (input.secretAlerts !== null) {
    for (const alert of input.secretAlerts) wanted.push(secretIssue(alert));
    return;
  }
  if (input.secretBacklog === 'absent') wanted.push(backlogIssue());
}

function wantedIssues(input: SecurityAlertInput): PlannedIssue[] {
  const wanted: PlannedIssue[] = [];
  if (input.codeScanningAvailable) appendCodeIssues(wanted, input);
  appendSecretIssues(wanted, input);
  return wanted;
}

function openIssuesByKey(
  open: readonly SecurityIssue[]
): Map<string, SecurityIssue> {
  return new Map(
    open.flatMap((issue) => {
      const key = securityAlertKey(issue.body);
      return key === null ? [] : [[key, issue] as const];
    })
  );
}

function issuesToUpdate(
  wanted: readonly PlannedIssue[],
  openByKey: ReadonlyMap<string, SecurityIssue>
): SecurityPlan['update'][number][] {
  return wanted.flatMap((item) => {
    const issue = openByKey.get(item.key);
    if (issue === undefined || issue.body.trim() === item.body.trim())
      return [];
    return [{ number: issue.number, item }];
  });
}

function closesCode(key: string, input: SecurityAlertInput): boolean {
  const code = key.startsWith('code:') || key === 'codeql:setup';
  return code && input.codeScanningAvailable;
}

function closesSecret(key: string, input: SecurityAlertInput): boolean {
  return key.startsWith('secret:') && input.secretAlerts !== null;
}

function closeNumber(
  issue: SecurityIssue,
  wantedByKey: ReadonlyMap<string, PlannedIssue>,
  input: SecurityAlertInput
): number | null {
  const key = securityAlertKey(issue.body);
  if (key === null || wantedByKey.has(key)) return null;
  if (closesCode(key, input) || closesSecret(key, input)) return issue.number;
  return null;
}

function issuesToClose(
  input: SecurityAlertInput,
  wantedByKey: ReadonlyMap<string, PlannedIssue>
): number[] {
  return input.openIssues.flatMap((issue) => {
    const number = closeNumber(issue, wantedByKey, input);
    return number === null ? [] : [number];
  });
}

export function planSecurityAlerts(input: SecurityAlertInput): SecurityPlan {
  const wanted = wantedIssues(input);
  const wantedByKey = new Map(wanted.map((item) => [item.key, item]));
  const openByKey = openIssuesByKey(input.openIssues);
  return {
    create: wanted.filter((item) => !openByKey.has(item.key)),
    update: issuesToUpdate(wanted, openByKey),
    close: issuesToClose(input, wantedByKey),
  };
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
