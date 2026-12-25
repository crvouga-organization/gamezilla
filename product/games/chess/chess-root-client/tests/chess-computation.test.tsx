import { expect, test } from 'bun:test';
import { i18n } from '@lingui/core';
import {
  type ActorHost,
  installActorHost,
  openActor,
} from '@platform/async-shared/actor';
import type {
  CompanionSuggestion,
  MoveVerdict,
} from '@platform/turn-game-shared/game-companion';
import {
  ChessGameReviewer,
  type ChessVerdict,
} from '@product/chess-companion-shared/game-review';
import { chessTurnGame } from '@product/chess-game-shared/chess-game';
import { chooseChessBotMove } from '@product/chess-match-shared/chess-bots';
import { chessCompanion } from '../src/chess-companion';
import { chessComputation } from '../src/chess-computation';

i18n.loadAndActivate({ locale: 'en', messages: {} });
const actions = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
const { rules } = chessTurnGame;
const moves = rules.moves(rules.replay(actions, actions.length), '', actions);
const request = { moves, viewer: 'white' } as const;
const tasks = chessCompanion.tasks;
if (!tasks) throw new Error('Missing chess tasks');

const host: ActorHost = (name) => {
  if (name !== 'chess-computation') return null;
  const worker = new Worker(new URL('./chess-worker.ts', import.meta.url).href);
  return {
    post: (value) => worker.postMessage(value),
    listen(receive, fail) {
      worker.addEventListener('message', (event) => receive(event.data));
      worker.addEventListener('error', (event) =>
        fail(new Error(event.message))
      );
    },
    close: () => worker.terminate(),
  };
};

test('local actor streams the engine verdicts in move order', async () => {
  const actor = openActor(chessComputation, { host: () => null });
  const raw = moves.map((m) => ({
    uci: m.action ?? '',
    san: m.label,
    before: m.before,
    after: m.after,
  }));
  const reference = new ChessGameReviewer(raw);
  const events: ChessVerdict[] = [];
  try {
    const result = await actor.ask(
      { kind: 'review', moves: raw, from: 0, quick: false },
      { onEvent: (v) => events.push(v) }
    );
    expect(result).toEqual({ kind: 'review', count: raw.length });
    expect(raw.map(() => reference.next())).toEqual(events);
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

test('worker streams identical localized reviews and quick second looks', async () => {
  const release = installActorHost(host);
  try {
    for (const quick of [false, true]) {
      const input = { ...request, quick, from: quick ? 2 : 0 };
      const reviewer = chessCompanion.review(input);
      const expected = Array.from({ length: reviewer.total }, () =>
        reviewer.next()
      );
      const actual: MoveVerdict[] = [];
      const complete = await new Promise<boolean>((resolve) => {
        expect(
          tasks.review(input, (v) => actual.push(v), resolve)
        ).toBeFunction();
      });
      expect(complete).toBe(true);
      expect(expected).toEqual(actual);
    }
  } finally {
    release();
  }
});

test('closing after the first verdict suppresses all remaining callbacks', async () => {
  const release = installActorHost(host);
  try {
    const seen: number[] = [];
    await new Promise<void>((resolve, reject) => {
      const stop = tasks.review(
        request,
        (v) => {
          seen.push(v.ply);
          stop?.();
          resolve();
        },
        () => {
          seen.push(-1);
          reject(new Error('Review completed after cancellation'));
        }
      );
    });
    await Promise.resolve();
    expect(seen).toEqual([1]);
  } finally {
    release();
  }
});

test('worker hints and engine replies preserve the local choices and random draws', async () => {
  const release = installActorHost(host);
  try {
    const position = moves[1]?.before;
    if (!position) throw new Error('Missing position');
    const hint = await new Promise<CompanionSuggestion | null>((resolve) =>
      tasks.suggest(position, resolve)
    );
    expect(hint).toEqual(chessCompanion.suggest(position));
    for (const strength of ['medium', 'hard'] as const) {
      let draws = 0;
      const random = () => {
        draws++;
        return 0.1;
      };
      const expected = chooseChessBotMove(position, strength, random);
      const count = draws;
      draws = 0;
      const action = await new Promise<string | null>((resolve) =>
        tasks.reply(position, strength, random, resolve)
      );
      expect(action).toEqual(expected);
      expect(draws).toBe(count);
    }
  } finally {
    release();
  }
});
