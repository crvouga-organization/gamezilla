import { expect, test } from 'bun:test';
import { evidenceFile } from '@product/exploratory-findings-server/resolve-findings';
import type { Replayed } from '@product/scenario-player-harness/replay-request';
import type { CorpusVerdict } from '../src/regression-corpus';
import {
  awaitsEvidence,
  counterexamplePlays,
  evidenceFor,
  playsOfTheSame,
} from '../src/replay-evidence';
import {
  FINGERPRINT,
  FOUND_AT,
  failing,
  played,
  regressionCase,
  skipping,
  tracked,
  unplayed,
} from './replays';

const HELD: CorpusVerdict = {
  id: 'purse-loses-coins',
  status: 'holds',
  detail: 'The purse lost a coin.',
  issue: 9,
  fingerprint: FINGERPRINT,
};
const FOREIGN: CorpusVerdict = {
  ...HELD,
  id: 'another',
  issue: 10,
  fingerprint: 'f'.repeat(16),
};

test.each<readonly [string, readonly Replayed[], object]>([
  ['passes', [played(), played()], { attempts: 2, reproduced: 0 }],
  ['fails', [played(), failing()], { attempts: 2, reproduced: 1 }],
  ['fails-differently', [failing('f'.repeat(16))], { reproduced: 0 }],
  ['skips-steps', [skipping(1)], { detail: '1 recorded steps no longer run' }],
  [
    'incompatible',
    [played({ verdict: 'incompatible', detail: 'format 9', outcome: null })],
    { detail: 'format 9' },
  ],
  ['incompatible', [], { detail: 'the issue holds no recording', attempts: 1 }],
])('a counterexample that %s says so', (replay, replays, more) => {
  const evidence = evidenceFor(tracked(), replays, [HELD, FOREIGN]);
  expect(evidence).toMatchObject({
    number: 9,
    replay,
    cases: [{ id: 'purse-loses-coins', status: 'holds' }],
    ...more,
  });
  expect(() =>
    evidenceFile({
      sha: FOUND_AT,
      at: '2026-12-01T13:00:00.000Z',
      url: 'https://github.com/example/repo/actions/runs/1',
      evidence: evidence === null ? [] : [evidence],
    })
  ).not.toThrow();
});

test.each<readonly [string, readonly Replayed[]]>([
  ['was not possible', [unplayed('unsupported'), unplayed('unsupported')]],
  ['stopped halfway once', [played(), unplayed('inconclusive')]],
])('a replay that %s is no evidence for or against a fix', (_, replays) => {
  expect(evidenceFor(tracked(), replays, [HELD])).toBeNull();
});

test('a counterexample that failed once stays unfixed even if another replay stopped halfway', () => {
  expect(
    evidenceFor(tracked(), [unplayed('inconclusive'), failing()], [])
  ).toMatchObject({ replay: 'fails', attempts: 2, reproduced: 1 });
});

test('a case that could not be replayed is no evidence that the defect stays fixed', () => {
  expect(
    evidenceFor(
      tracked(),
      [played(), played()],
      [{ ...HELD, status: 'unsupported' }]
    )
  ).toMatchObject({ replay: 'passes', cases: [] });
});

test('every tracked counterexample is played twice where it was found, and one without a recording still gets an answer', () => {
  const unrecorded = tracked({ replay: null });
  expect(
    counterexamplePlays([tracked(), unrecorded], 'in-process', []).map(
      ({ fidelity }) => fidelity
    )
  ).toEqual(['in-process', 'in-process']);
  expect([tracked(), unrecorded].map(awaitsEvidence)).toEqual([true, true]);
});

test('a counterexample the corpus already replayed is played once more, not twice, and still has two attempts', () => {
  const subject = regressionCase();
  const other = tracked(
    { invariant: 'purse.opens', fingerprints: ['f'.repeat(16)] },
    10
  );
  const corpus = [{ subject, replayed: failing() }];
  const again = counterexamplePlays([tracked(), other], 'in-process', corpus);
  expect(again.map(({ subject: { issue } }) => issue.number)).toEqual([
    9, 10, 10,
  ]);
  const known = playsOfTheSame([tracked(), other], corpus);
  expect(known.map(({ subject: { issue } }) => issue.number)).toEqual([9]);
  expect(
    evidenceFor(
      tracked(),
      [...known.map(({ replayed }) => replayed), played()],
      []
    )
  ).toMatchObject({ replay: 'fails', attempts: 2, reproduced: 1 });
});
