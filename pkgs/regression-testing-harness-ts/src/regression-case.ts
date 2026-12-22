import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { ScenarioOutcome } from '@pkgs/deterministic-scenario-shared-ts/outcome';
import type { ScenarioReplay } from '@pkgs/deterministic-scenario-shared-ts/replay';
import {
  IncompatibleReplay,
  readReplay,
  scenarioReplay,
} from '@pkgs/deterministic-scenario-shared-ts/replay';
import type { JsonValue } from '@pkgs/harness-root-shared-ts/json';
import { assertJsonValue } from '@pkgs/harness-root-shared-ts/json';

export const REGRESSION_CASE_SCHEMA = 'gamezilla.regression-case';
export const REGRESSION_CASE_VERSION = 1;

export type RegressionCase = {
  readonly schema: typeof REGRESSION_CASE_SCHEMA;
  readonly version: typeof REGRESSION_CASE_VERSION;
  readonly id: string;
  readonly summary: string;
  readonly invariant: string | null;
  readonly issue: number | null;
  readonly failedAt: string;
  readonly stepsBeforeFailure: number;
  readonly supersededBy: string | null;
  readonly replay: ScenarioReplay;
};

type JsonRecord = { readonly [key: string]: JsonValue };

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const COMMIT = /^[0-9a-f]{40}$/;

function isRecord(value: JsonValue): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(source: JsonRecord, key: string, shape = /\S/): string {
  const value = source[key];
  if (typeof value !== 'string' || !shape.test(value))
    throw new TypeError(`regression case: ${key} is missing or malformed`);
  return value;
}

function optionalText(source: JsonRecord, key: string): string | null {
  return source[key] === null ? null : text(source, key);
}

function wholeNumber(source: JsonRecord, key: string): number {
  const value = source[key];
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new TypeError(`regression case: ${key} must be a whole number`);
  return value;
}

export function parseRegressionCase(value: unknown): RegressionCase {
  const source = assertJsonValue(value);
  if (!isRecord(source) || source['schema'] !== REGRESSION_CASE_SCHEMA)
    throw new IncompatibleReplay(`it is not a ${REGRESSION_CASE_SCHEMA} file`);
  if (source['version'] !== REGRESSION_CASE_VERSION)
    throw new IncompatibleReplay(
      `regression case format ${String(source['version'])}, this checkout reads format ${String(REGRESSION_CASE_VERSION)}`
    );
  const replay = readReplay(source['replay']);
  if (replay.fingerprint === null)
    throw new TypeError('regression case: the replay names no fingerprint');
  return {
    schema: REGRESSION_CASE_SCHEMA,
    version: REGRESSION_CASE_VERSION,
    id: text(source, 'id', ID),
    summary: text(source, 'summary'),
    invariant: optionalText(source, 'invariant'),
    issue: source['issue'] === null ? null : wholeNumber(source, 'issue'),
    failedAt: text(source, 'failedAt', COMMIT),
    stepsBeforeFailure: wholeNumber(source, 'stepsBeforeFailure'),
    supersededBy: optionalText(source, 'supersededBy'),
    replay,
  };
}

export type RegressionIdentity = Pick<
  RegressionCase,
  'id' | 'summary' | 'issue' | 'failedAt'
>;

export function regressionCaseFrom(
  { id, summary, issue, failedAt }: RegressionIdentity,
  { scenario, failure, commands }: ScenarioOutcome
): RegressionCase {
  assert.ok(failure !== null, 'a regression case records a failing scenario');
  return parseRegressionCase({
    schema: REGRESSION_CASE_SCHEMA,
    version: REGRESSION_CASE_VERSION,
    id,
    summary,
    invariant: failure.invariant,
    issue,
    failedAt,
    stepsBeforeFailure: Math.min(failure.step, commands.applied),
    supersededBy: null,
    replay: scenarioReplay(scenario, failure.fingerprint),
  });
}
