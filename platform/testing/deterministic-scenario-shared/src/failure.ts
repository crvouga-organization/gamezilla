import { assert } from '@platform/assert-shared/singleton';
import { BrokenContract } from './broken-contract';
import { digestText } from './digest';
import stackWorkspaces from './stack-workspaces.json';

export type FailureKind =
  | 'invariant'
  | 'crash'
  | 'nondeterminism'
  | 'stalled'
  | 'generator';

type FailurePhase = 'open' | 'steps' | 'settle' | 'close';

export type FailureSite = {
  readonly phase: FailurePhase;
  readonly step: number;
  readonly action: string | null;
  readonly virtualMs: number;
};

export type ScenarioFailure = FailureSite & {
  readonly kind: FailureKind;
  readonly invariant: string | null;
  readonly errorName: string;
  readonly message: string;
  readonly frames: readonly string[];
  readonly fingerprint: string;
};

export type Verdict = Pick<ScenarioFailure, 'kind' | 'invariant'>;

export class JudgedError extends Error {
  readonly verdict: Verdict;
  constructor(message: string, verdict: Verdict, cause: unknown) {
    assert.nonEmptyString(message, 'a judged error says what went wrong');
    super(message, { cause });
    this.name = 'JudgedError';
    this.verdict = verdict;
  }
}

const CAUSE_DEPTH = 6;
const FRAME_LIMIT = 12;
const MESSAGE_LIMIT = 4_000;
const SHAPE_LIMIT = 200;
const SOURCE_FRAME =
  /at (?:async )?(?:(?<name>[^\s(]+)[^(]*\()?.*?(?<file>(?:apps|libs|pkgs|product|platform)\/[^:)]+\.[cm]?tsx?)(?::(?<line>\d+))?/;
const ASSERTION_LIBRARY = 'platform/std/assert-shared/src/';
const TEST_INFRASTRUCTURE_FILE =
  /^(?:apps|libs|pkgs|platform\/[^/]+|product\/(?:games\/)?[^/]+)\/[^/]*(?:harness|bun-test-solid|deterministic-scenario|exploratory-testing|regression-testing)[^/]*\/|\/tests\//;

const recordedWorkspacePaths = new Map(Object.entries<string>(stackWorkspaces));

function stableSourceFile(file: string): string {
  const segments = file.split('/');
  let workspace = '';
  for (const segment of segments.slice(0, -1)) {
    workspace = workspace ? workspace + '/' + segment : segment;
    const legacy = recordedWorkspacePaths.get(workspace);
    if (legacy !== undefined) return legacy + file.slice(workspace.length);
  }
  return file;
}

export function causesOf(error: unknown): readonly unknown[] {
  const causes = [error];
  for (let depth = 0; depth < CAUSE_DEPTH; depth++) {
    const last = causes.at(-1);
    if (!(last instanceof Error) || last.cause === undefined) break;
    causes.push(last.cause);
  }
  return causes;
}

function textOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function repositoryFrames(error: unknown): readonly string[] {
  if (!(error instanceof Error) || error.stack === undefined) return [];
  const frames: string[] = [];
  for (const line of error.stack.split('\n')) {
    if (line.includes('node_modules')) continue;
    const parts = SOURCE_FRAME.exec(line)?.groups;
    const file = parts?.['file'];
    if (file === undefined || file.startsWith(ASSERTION_LIBRARY)) continue;
    frames.push(
      `${stableSourceFile(file)}:${parts?.['line'] ?? '?'} ${parts?.['name'] ?? '<anonymous>'}`
    );
    if (frames.length === FRAME_LIMIT) break;
  }
  return frames;
}

export function isTestInfrastructureFrame(frame: string): boolean {
  return TEST_INFRASTRUCTURE_FILE.test(stableSourceFile(frame));
}

export function productFrame(frames: readonly string[]): string | null {
  return frames.find((frame) => !isTestInfrastructureFrame(frame)) ?? null;
}

function messageShape(message: string): string {
  return message
    .replace(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
      '<id>'
    )
    .replace(/\b(?=[0-9a-f]*\d)[0-9a-f]{8,}\b/gi, '<hash>')
    .replace(/-?\d+(?:\.\d+)?/g, '#')
    .replace(/#(?:\s*,\s*#)+/g, '#…')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, SHAPE_LIMIT);
}

function withoutLine(frame: string | null): string {
  return frame?.replace(/:(?:\d+|\?) /, ' ') ?? '';
}

function withSymptom(message: string, symptom: unknown): string {
  if (symptom === undefined) return message;
  return `${message}\nIt was followed by: ${textOf(causesOf(symptom).at(-1))}`;
}

export function describeFailure(args: {
  readonly family: string;
  readonly kind: FailureKind;
  readonly invariant: string | null;
  readonly error: unknown;
  readonly symptom?: unknown;
  readonly site: FailureSite;
}): ScenarioFailure {
  const cause = causesOf(args.error).at(-1);
  const errorName = cause instanceof Error ? cause.name : typeof cause;
  const message = textOf(cause);
  const frames = repositoryFrames(cause);
  const identity = [
    args.family,
    args.kind,
    args.invariant ?? errorName,
    messageShape(cause instanceof BrokenContract ? cause.claim : message),
    args.kind === 'crash' ? withoutLine(productFrame(frames)) : '',
  ];
  return {
    ...args.site,
    kind: args.kind,
    invariant: args.invariant,
    errorName,
    message: withSymptom(message, args.symptom).slice(0, MESSAGE_LIMIT),
    frames,
    fingerprint: digestText(identity.join('\n')),
  };
}
