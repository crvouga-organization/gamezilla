import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { executionDigest } from '@platform/deterministic-scenario-shared/outcome';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import { regressionSuite } from '@platform/regression-testing-harness/regression-suite';
import { findChessOpponent, timePasses } from '../src/actions';
import { CHOICES, USUAL_OPENING } from '../src/choices';
import { INVARIANT } from '../src/doubts';
import { nextRequestArrivesAgain } from '../src/faults';
import { truthOf } from '../src/game-ledger';
import { PEOPLE } from '../src/people';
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

test.each(CHOICES.map((choice) => [choice.id, choice.seats] as const))(
  '%s forms exactly one rated match when the final search arrives twice',
  async (id, seats) => {
    const target = seats === 2 ? MATCHES.pairs : MATCHES.groups;
    await using run = await target.open(
      exampleSetup('duplicate final search', {
        choices: [id],
        opening: USUAL_OPENING,
        begins: 'apart',
      })
    );
    const players = PEOPLE.slice(0, seats);
    for (const person of players.slice(0, -1))
      await run.apply(findChessOpponent, `${person}-phone`, id);
    await run.apply(timePasses, 1000);
    expect(await run.read(({ ledger }) => ledger.lives.all())).toHaveLength(0);
    const last = `${present(players.at(-1), 'final player')}-phone`;
    await run.apply(nextRequestArrivesAgain, last, 50);
    await run.apply(findChessOpponent, last, id);
    await run.apply(timePasses, 1000);
    const matches = await run.read(({ ledger }) =>
      ledger.lives.all().map(truthOf)
    );
    expect(matches).toHaveLength(1);
    const match = present(matches[0], 'formed match');
    expect(match.choice).toBe(id);
    const stakes = await run.read(
      ({ ledger }) => ledger.known().games.get(match.id)?.stakes
    );
    const result = await run.finish();
    expect([...match.seats].sort()).toEqual([...players].sort());
    expect(stakes).toBe('rated');
    expect(result.failure).toBeNull();
  }
);
