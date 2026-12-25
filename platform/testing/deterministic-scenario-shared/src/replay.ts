import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { JsonValue } from '@pkgs/harness-root-shared-ts/json';
import { assertJsonValue } from '@pkgs/harness-root-shared-ts/json';
import { missingAt } from './fidelity-gaps';
import type { ScenarioOutcome } from './outcome';
import type { Scenario } from './scenario';
import { parseScenario } from './scenario';
import type { ExecutionLimits, ScenarioTarget } from './target';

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

export function requireSupport(
  target: ScenarioTarget,
  scenario: Pick<Scenario, 'fidelity' | 'steps' | 'network'>
): void {
  const missing = missingAt(target, scenario, scenario.fidelity);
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
