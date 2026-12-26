import { expect, test } from 'bun:test';
import { connectFourSearch } from '../src/connect-four-analysis';
import entry from '../src/connect-four-analysis.actor';
import { connectFourGameShared } from '../src/connect-four-game';
import { connectFourRules } from '../src/connect-four-rules';

const { actor } = connectFourSearch;
const context = { signal: new AbortController().signal, emit: () => undefined };
const late = 'c4:1:611523561222603364514146102042630440';

test('the analysis actor distinguishes exact endgames, opening drops and Pop Out', async () => {
  expect(entry).toBe(connectFourSearch.entry);
  const run = actor.create();
  for (const [position, mode] of [
    [connectFourRules.initial(), 'quick'],
    ['c4:2:p71:0,1', 'hint'],
    [late, 'finished'],
  ] as const) {
    const result = await run({ kind: 'evaluate', position, mode }, context);
    expect(actor.output(result)).toBe(true);
    if (result.kind !== 'evaluation') throw new Error('Expected evaluation');
    expect(result.value.exact).toBe(mode === 'finished');
    const { choices } = result.value;
    expect(choices.length).toBeGreaterThan(0);
    if (mode === 'hint')
      expect(choices.some((choice) => choice.kind === 'pop')).toBe(true);
    if (mode === 'finished')
      expect(choices.map((choice) => choice.forced).sort()).toEqual([
        'draw',
        'loss',
        'win',
      ]);
  }
});

test('the actor rejects corrupt proofs and only replies with legal columns', async () => {
  for (const value of [
    null,
    { exact: true, choices: [null] },
    {
      exact: false,
      choices: [{ kind: 'drop', column: 1, score: Infinity, forced: null }],
    },
  ])
    expect(actor.output({ kind: 'evaluation', value })).toBe(false);
  const position = connectFourRules.initial();
  const reply = await actor.create()(
    { kind: 'reply', position, strength: 'medium' },
    context
  );
  if (reply.kind !== 'reply' || typeof reply.action !== 'string')
    throw new Error('Expected a column');
  expect(connectFourRules.legal(position)).toContain(reply.action);
  const key = connectFourGameShared.capabilities.history.positionKey;
  expect(key(position)).not.toBe(key(late));
  expect(key('c4:1:0123')).toBe(key('c4:1:2301'));
});
