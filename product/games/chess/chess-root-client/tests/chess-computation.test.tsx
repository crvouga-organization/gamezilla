import { afterEach, beforeEach, expect, test } from 'bun:test';
import { i18n } from '@lingui/core';
import { type ActorHost, installActorHost } from '@platform/actor-shared/actor';
import type {
  CompanionSuggestion,
  MoveVerdict,
} from '@platform/turn-game-shared/game-companion';
import { chessTurnGame } from '@product/chess-game-shared/chess-game';
import { chooseChessBotMove } from '@product/chess-match-shared/chess-bots';
import { chessCompanion } from '../src/chess-companion';

i18n.loadAndActivate({ locale: 'en', messages: {} });
const actions = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
const { rules } = chessTurnGame;
const moves = rules.moves(rules.replay(actions, actions.length), '', actions);
const request = { moves, viewer: 'white' } as const;
const tasks = chessCompanion.tasks;
if (!tasks) throw new Error('Missing chess tasks');

const WORKER_TEST_TIMEOUT_MS = 15_000;
function useChessWorkerHost() {
  const workers = new Set<Worker>();
  let release: () => void;

  const host: ActorHost = (name) => {
    if (name !== 'chess-computation') return null;
    const worker = new Worker(
      new URL('./chess-worker.ts', import.meta.url).href
    );
    workers.add(worker);
    return {
      post: (value) => worker.postMessage(value),
      listen(receive, fail) {
        worker.addEventListener('message', (event) => receive(event.data));
        worker.addEventListener('error', (event) =>
          fail(new Error(event.message))
        );
      },
      close: () => {
        workers.delete(worker);
        worker.terminate();
      },
    };
  };

  beforeEach(() => {
    release = installActorHost(host);
  });

  afterEach(() => {
    release();
    for (const worker of workers) worker.terminate();
    workers.clear();
  });
}

useChessWorkerHost();

test(
  'worker streams identical localized reviews and quick second looks',
  async () => {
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
  },
  WORKER_TEST_TIMEOUT_MS
);

test(
  'closing after the first verdict suppresses all remaining callbacks',
  async () => {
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
  },
  WORKER_TEST_TIMEOUT_MS
);

test(
  'worker hints and engine replies preserve the local choices and random draws',
  async () => {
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
  },
  WORKER_TEST_TIMEOUT_MS
);
