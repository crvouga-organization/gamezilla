import { expect, test } from 'bun:test';
import { executionDigest } from '@pkgs/deterministic-scenario-shared-ts/outcome';
import {
  IncompatibleReplay,
  readReplay,
  replayScenario,
  scenarioReplay,
} from '@pkgs/deterministic-scenario-shared-ts/replay';
import { parseScenario } from '@pkgs/deterministic-scenario-shared-ts/scenario';
import { mailboxTarget } from './mailbox-fixture';

const WRITTEN_BY_FORMAT_1 = {
  schema: 'gamezilla.scenario-replay',
  version: 1,
  fingerprint: '0123456789abcdef',
  scenario: {
    target: 'test/mailbox@drops-long-letters',
    fidelity: 'in-process',
    seed: 1,
    input: null,
    network: null,
    steps: [{ action: 'post', args: ['ann', 8] }],
    decisions: null,
  },
} as const;

test('a replay written by format 1 still runs and still fails', async () => {
  const { scenario } = readReplay(WRITTEN_BY_FORMAT_1);
  const { failure } = await replayScenario(
    mailboxTarget('drops-long-letters'),
    scenario,
    null
  );
  expect(failure?.invariant).toBe('mailbox.everything-arrives');
});

test('a replay can be read bare, wrapped, or from inside a finding', () => {
  const { scenario, fingerprint } = WRITTEN_BY_FORMAT_1;
  const expected = scenarioReplay(parseScenario(scenario), fingerprint);
  expect(readReplay(WRITTEN_BY_FORMAT_1)).toEqual(expected);
  expect(readReplay({ replay: WRITTEN_BY_FORMAT_1 })).toEqual(expected);
  expect(readReplay(scenario)).toEqual({ ...expected, fingerprint: null });
});

test.each<[string, unknown, string]>([
  [
    'a newer format',
    { ...WRITTEN_BY_FORMAT_1, version: 2 },
    'format 2, this checkout reads format 1',
  ],
  [
    'another kind of file',
    { ...WRITTEN_BY_FORMAT_1, schema: 'gamezilla.trace' },
    'unknown schema gamezilla.trace',
  ],
  [
    'a damaged scenario',
    { ...WRITTEN_BY_FORMAT_1, scenario: { target: 'test/mailbox' } },
    'fidelity must be one of',
  ],
  ['a list', [], 'it is not a replay object'],
])(
  'refuses %s without claiming the defect is fixed',
  (_name, value, detail) => {
    const read = () => readReplay(value);
    expect(read).toThrow(IncompatibleReplay);
    expect(read).toThrow(detail);
    expect(read).toThrow('says nothing about whether the defect is fixed');
  }
);

test('a recorded scenario replays the same execution, decision by decision', async () => {
  const target = mailboxTarget(null);
  const network = {
    latencyMeanMs: 6,
    latencyJitterMs: 5,
    dropProbability: 0,
    duplicateProbability: 0.4,
    reorderWindowMs: 9,
    partitionProbability: 0,
    healProbability: 0,
  };
  const recorded = await target.play(
    { fidelity: 'in-process', seed: 11, input: null, network, decisions: null },
    async (session) => {
      for (const pages of [1, 2, 3, 4, 5])
        await session.perform({ action: 'post', args: ['ann', pages] });
    },
    null
  );
  expect(recorded.scenario.decisions?.network?.picks.length).toBeGreaterThan(0);
  const replayed = await replayScenario(
    target,
    {
      ...parseScenario(JSON.parse(JSON.stringify(recorded.scenario))),
      seed: 99,
    },
    null
  );
  expect(executionDigest(replayed)).toBe(executionDigest(recorded));
  expect(replayed.scenario.decisions).toEqual(recorded.scenario.decisions);
});
