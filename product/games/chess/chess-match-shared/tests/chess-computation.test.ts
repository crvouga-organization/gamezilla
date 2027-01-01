import { expect, test } from 'bun:test';
import { installActorHost, openActor } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import {
  ChessGameReviewer,
  type ChessVerdict,
} from '@product/chess-companion-shared/game-review';
import type { Result } from '../src/chess-computation';
import entry, { chessComputation } from '../src/chess-computation.actor';
import { chessReply, prepareChessTask, runChessTask } from '../src/chess-reply';
import { chessRules as rules } from '../src/chess-rules';
import { ChessSecondLook } from '../src/chess-second-look';

const actions = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
const moves = rules.moves(rules.replay(actions, actions.length), '', actions);
const raw = moves.map((m) => ({
  uci: m.action ?? '',
  san: m.label,
  before: m.before,
  after: m.after,
}));

test('local actor streams the engine verdicts in move order', async () => {
  const actor = openActor(chessComputation, { host: () => null });
  const reference = new ChessGameReviewer(raw);
  const events: ChessVerdict[] = [];
  try {
    const result = await actor.ask(
      { kind: 'review', moves: raw, from: 0, quick: false },
      { onEvent: (v) => events.push(v) }
    );
    expect(result).toEqual({ kind: 'review', count: raw.length });
    expect(raw.map(() => reference.next())).toEqual(events);
    expect(events[2]?.mateLine).toBe('2... Qh4#');
    expect(chessComputation.event?.({ ...events[2], mateLine: 1 })).toBe(false);
    expect(
      chessComputation.input({
        kind: 'review',
        moves: raw,
        from: -1,
        quick: false,
      })
    ).toBe(false);
  } finally {
    actor.stop();
  }
});

function host(prepared: string[]) {
  return installActorHost(
    () => {
      const [caller, worker] = localPorts();
      entry(worker);
      return caller;
    },
    (name) => prepared.push(name)
  );
}

test('scheduled hints and bot replies respect difficulty, cancellation and mate', async () => {
  const position = rules.initial();
  const legal = rules.legal(position);
  const request = { kind: 'hint', position } as const;
  expect(runChessTask(request, () => undefined)).toBeNull();
  const prepared: string[] = [];
  const uninstall = host(prepared);
  try {
    prepareChessTask();
    expect(prepared).toEqual([chessComputation.name]);
    let cancelled = 0;
    const stop = runChessTask(request, () => cancelled++);
    stop?.();
    const hint = Promise.withResolvers<Result | null>();
    runChessTask(request, hint.resolve);
    const result = await hint.promise;
    if (result?.kind !== 'hint' || !result.suggestion)
      throw new Error('Expected a hint');
    expect(legal).toContain(result.suggestion.uci);
    expect(
      chessReply(
        position,
        'easy',
        () => 0,
        () => undefined
      )
    ).toBeNull();
    for (const draw of [0, 1]) {
      const reply = Promise.withResolvers<string | null>();
      chessReply(position, 'medium', () => draw, reply.resolve);
      const choice = await reply.promise;
      if (choice === null) throw new Error('Expected a legal move');
      expect(legal).toContain(choice);
    }
    const mate = Promise.withResolvers<string | null>();
    chessReply(
      rules.replay(actions, actions.length),
      'hard',
      () => 0,
      mate.resolve
    );
    expect(await mate.promise).toBeNull();
    expect(cancelled).toBe(0);
  } finally {
    uninstall();
  }
});

function nextVerdict(reference: ChessSecondLook) {
  for (let i = 0; i < 10000; i++) {
    if (!reference.think()) continue;
    expect(reference.think()).toBe(true);
    return reference.next();
  }
  throw new Error('Review did not advance');
}

test('quick reviews stream the same second looks as incremental evaluation', async () => {
  const uninstall = host([]);
  const events: ChessVerdict[] = [];
  try {
    const done = Promise.withResolvers<Result | null>();
    runChessTask(
      { kind: 'review', moves: raw, from: 1, quick: true },
      done.resolve,
      (verdict) => events.push(verdict)
    );
    expect(await done.promise).toEqual({
      kind: 'review',
      count: raw.length - 1,
    });
    const reference = new ChessSecondLook(raw, 1);
    for (const event of events) expect(nextVerdict(reference)).toEqual(event);
    expect(events).toHaveLength(raw.length - 1);
  } finally {
    uninstall();
  }
});

test('malformed computation requests, results and verdicts are refused', () => {
  expect(chessComputation.event?.(null)).toBe(false);
  expect(chessComputation.input(null)).toBe(false);
  expect(chessComputation.output(null)).toBe(false);
  expect(
    chessComputation.input({ kind: 'reply', position: '', strength: 'easy' })
  ).toBe(false);
  expect(chessComputation.output({ kind: 'reply', choice: { best: 1 } })).toBe(
    false
  );
  expect(
    chessComputation.output({ kind: 'hint', suggestion: { uci: 'a2a4' } })
  ).toBe(false);
});
