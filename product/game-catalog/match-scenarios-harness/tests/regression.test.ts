import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { executionDigest } from '@pkgs/deterministic-scenario-shared-ts/outcome';
import { replayScenario } from '@pkgs/deterministic-scenario-shared-ts/replay';
import { exampleSetup } from '@pkgs/deterministic-scenario-shared-ts/script-lifecycle';
import { regressionSuite } from '@pkgs/regression-testing-harness-ts/regression-suite';
import { findChessOpponent, timePasses } from '../src/actions';
import { CHOICES, USUAL_OPENING } from '../src/choices';
import { INVARIANT } from '../src/doubts';
import { MATCH_TARGETS, MATCHES } from '../src/targets';

regressionSuite(MATCH_TARGETS, join(import.meta.dir, '..'));

test('two searches form the same match and run the same checks after replay', async () => {
  const choice = present(
    CHOICES.find(({ game }) => game === 'chess'),
    'a chess match'
  );
  await using run = await MATCHES.pairs.open(
    exampleSetup('pair two phones', {
      choices: [choice.id],
      opening: USUAL_OPENING,
      begins: 'apart',
    })
  );
  await run.apply(findChessOpponent, 'ann-phone', choice.id);
  await run.apply(findChessOpponent, 'bob-phone', choice.id);
  await run.apply(timePasses, 1000);
  expect(await run.read(({ ledger }) => ledger.lives.all().length)).toBe(1);
  const played = await run.finish();
  expect(played.failure).toBeNull();
  expect(played.checks[INVARIANT.beginnings]).toBeGreaterThan(0);
  expect(played.checks[INVARIANT.searchEnds]).toBeGreaterThan(0);
  const replayed = await replayScenario(MATCHES.pairs, played.scenario, null);
  expect(executionDigest(replayed)).toBe(executionDigest(played));
  expect(replayed.checks).toEqual(played.checks);
});
