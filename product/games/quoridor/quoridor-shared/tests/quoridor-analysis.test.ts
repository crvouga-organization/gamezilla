import { expect, test } from 'bun:test';
import { quoridorSearch } from '../src/quoridor-analysis';
import entry from '../src/quoridor-analysis.actor';
import { quoridorGameShared } from '../src/quoridor-game';
import { quoridorRules } from '../src/quoridor-rules';

test('the analysis actor returns legal routes and bot replies for the same turn', async () => {
  expect(entry).toBe(quoridorSearch.entry);
  const { actor } = quoridorSearch;
  const run = actor.create();
  const context = {
    signal: new AbortController().signal,
    emit: () => undefined,
  };
  const position = quoridorRules.initial();
  const result = await run(
    { kind: 'evaluate', position, mode: 'hint' },
    context
  );
  expect(actor.output(result)).toBe(true);
  if (result.kind !== 'evaluation') throw new Error('Expected evaluation');
  const legal = quoridorRules.legal(position);
  expect(result.value.length).toBeGreaterThan(0);
  for (const candidate of result.value)
    expect(legal).toContain(candidate.action);
  const reply = await run(
    { kind: 'reply', position, strength: 'medium' },
    context
  );
  expect(actor.output(reply)).toBe(true);
  if (reply.kind !== 'reply' || !Array.isArray(reply.action))
    throw new Error('Expected tied replies');
  expect(reply.action.length).toBeGreaterThan(0);
  for (const action of reply.action) expect(legal).toContain(action);
  const key = quoridorGameShared.capabilities.history.positionKey;
  expect(key(position)).not.toBe(key(quoridorRules.replay(['e2'], 1)));
});

test('the actor rejects malformed evaluations and non-finite routes', () => {
  const candidate = {
    action: 'e2',
    score: 1,
    win: false,
    winningReply: null,
    routes: [7, 8],
  };
  for (const value of [
    [null],
    [{ ...candidate, routes: [NaN] }],
    [{ ...candidate, winningReply: 1 }],
  ])
    expect(quoridorSearch.actor.output({ kind: 'evaluation', value })).toBe(
      false
    );
});
