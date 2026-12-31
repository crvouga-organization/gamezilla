import { assert } from '@platform/assert-shared/singleton';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import { assertJsonValue } from '@platform/test-runtime-shared/json';
import { createRng } from '@platform/test-runtime-shared/rng';
import type { Moment } from '@platform/test-runtime-shared/runtime-types';
import { missingAt } from './fidelity-gaps';
import { deadlineOffsets, type ScenarioOutcome } from './outcome';
import type { Scenario } from './scenario';
import { parseScenario } from './scenario';
import { ELAPSE } from './system-definition';
import type {
  ElapseRange,
  ExecutionLimits,
  ScenarioTarget,
  StartRange,
} from './target';

export const REPLAY_SCHEMA = 'scenario-replay';
export const REPLAY_VERSION = 1;

export type ScenarioReplay = {
  readonly schema: typeof REPLAY_SCHEMA;
  readonly version: typeof REPLAY_VERSION;
  readonly fingerprint: string | null;
  readonly scenario: Scenario;
};

export class IncompatibleReplay extends Error {
  constructor(detail: string) {
    assert.nonEmptyString(detail, 'an incompatible replay says why');
    super(
      `This replay cannot run here: ${detail}. That says nothing about whether the defect is fixed.`
    );
    this.name = 'IncompatibleReplay';
  }
}

export function scenarioReplay(
  scenario: Scenario,
  fingerprint: string | null
): ScenarioReplay {
  return {
    schema: REPLAY_SCHEMA,
    version: REPLAY_VERSION,
    fingerprint,
    scenario,
  };
}

type JsonRecord = { readonly [key: string]: JsonValue };

const inRange = (startsAt: number, { firstMs, lastMs }: StartRange): boolean =>
  startsAt >= firstMs && startsAt <= lastMs;

function isRecord(value: JsonValue | undefined): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function scenarioIn(value: JsonValue | undefined): Scenario {
  try {
    return parseScenario(value);
  } catch (error) {
    throw new IncompatibleReplay(
      error instanceof Error ? error.message : String(error)
    );
  }
}

export function readReplay(value: unknown): ScenarioReplay {
  const document = assertJsonValue(value);
  if (!isRecord(document))
    throw new IncompatibleReplay('it is not a replay object');
  const source = isRecord(document['replay']) ? document['replay'] : document;
  if (source['schema'] === undefined && source['target'] !== undefined)
    return scenarioReplay(scenarioIn(source), null);
  if (source['schema'] !== REPLAY_SCHEMA)
    throw new IncompatibleReplay(`unknown schema ${String(source['schema'])}`);
  if (source['version'] !== REPLAY_VERSION)
    throw new IncompatibleReplay(
      `format ${String(source['version'])}, this checkout reads format ${String(REPLAY_VERSION)}`
    );
  const { fingerprint } = source;
  return scenarioReplay(
    scenarioIn(source['scenario']),
    typeof fingerprint === 'string' ? fingerprint : null
  );
}

function unreachableStart(
  { id, starts }: ScenarioTarget,
  { startsAt }: Moment
): readonly string[] {
  if (startsAt === undefined) return [];
  if (starts !== null && inRange(startsAt, starts)) return [];
  return [`${id} cannot start at ${String(startsAt)}`];
}

export function requireSupport(
  target: ScenarioTarget,
  scenario: Pick<Scenario, 'fidelity' | 'steps' | 'network'> & Moment
): void {
  const missing = [
    ...missingAt(target, scenario, scenario.fidelity),
    ...unreachableStart(target, scenario),
  ];
  if (missing.length > 0) throw new IncompatibleReplay(missing.join(', '));
}

export async function replayScenario(
  target: ScenarioTarget,
  scenario: Scenario,
  limits: ExecutionLimits | null
): Promise<ScenarioOutcome> {
  requireSupport(target, scenario);
  const { target: _target, steps, ...setup } = scenario;
  return target.play(
    setup,
    async (session) => {
      for (const step of steps) await session.perform(step);
    },
    limits
  );
}

export type DeadlineChange = {
  readonly at: number;
  readonly delay: number;
  readonly ms: number;
};

function* waitsAt(
  window: { at: number; seen: Set<number> },
  delay: number,
  scenario: Scenario,
  { minMs, maxMs }: ElapseRange
): Generator<DeadlineChange> {
  const { at, seen } = window;
  const step = scenario.steps[at];
  for (const ms of deadlineOffsets(delay)) {
    if (!Number.isSafeInteger(ms) || ms < Math.max(0, minMs) || ms > maxMs)
      continue;
    if (seen.has(ms)) continue;
    if (step?.action === ELAPSE && step.args[0] === ms) continue;
    seen.add(ms);
    yield { at, delay, ms };
  }
}

export function* deadlineChanges(
  target: ScenarioTarget,
  base: ScenarioOutcome,
  from = 0
): Generator<DeadlineChange> {
  const { scenario, deadlines } = base;
  if (
    !deadlines ||
    base.failure ||
    scenario.fidelity !== 'in-process' ||
    !target.elapse
  )
    return;
  const rng = createRng(scenario.seed).fork('deadlines');
  const windows = deadlines
    .filter(({ at }) => at >= from)
    .map(({ at, delaysMs }) => ({
      at,
      delaysMs,
      seen: new Set<number>(),
      rank: at === scenario.steps.length ? 1 : rng.next(),
    }))
    .sort((a, b) => a.rank - b.rank);
  const count = windows.reduce((n, row) => Math.max(n, row.delaysMs.length), 0);
  for (let index = 0; index < count; index++) {
    for (const window of windows) {
      const delay = window.delaysMs[index];
      if (delay !== undefined)
        yield* waitsAt(window, delay, scenario, target.elapse);
    }
  }
}

export function atDeadline(
  scenario: Scenario,
  { at, ms }: DeadlineChange
): Scenario {
  const replace = scenario.steps[at]?.action === ELAPSE;
  return {
    ...scenario,
    steps: scenario.steps.toSpliced(at, Number(replace), {
      action: ELAPSE,
      args: [ms],
    }),
  };
}

export function reachedDeadline(
  outcome: ScenarioOutcome,
  { at, delay, ms }: DeadlineChange
): boolean {
  const entry = outcome.timeline[at];
  return (
    entry?.action === ELAPSE &&
    entry.args[0] === ms &&
    entry.toMs - entry.fromMs === ms &&
    !!outcome.deadlines?.some(
      (row) => row.at === at && row.delaysMs.includes(delay)
    )
  );
}
