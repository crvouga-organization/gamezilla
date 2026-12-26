import { expect, test } from 'bun:test';
import { installActorHost } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import type {
  CompanionSuggestion,
  MoveVerdict,
} from '@platform/turn-game-shared/game-companion';
import { connectFourCompanion } from '@product/connect-four-client/connect-four-review';
import entry from '@product/connect-four-shared/connect-four-analysis.actor';
import {
  connectFourBots,
  connectFourRules,
} from '@product/connect-four-shared/connect-four-rules';

function history(drops: string) {
  return connectFourRules.moves('c4:1:' + drops, '', [...drops]);
}

test('actor review and hint match local results from a resumed position', async () => {
  const moves = history('0010203');
  const tasks = connectFourCompanion.tasks;
  const position = moves.at(-2)?.before;
  if (!tasks || !position) throw new Error('Missing analysis fixture');
  const release = installActorHost((name) => {
    if (name !== 'connect-four-analysis') return null;
    const [client, worker] = localPorts();
    entry(worker);
    return client;
  });
  try {
    for (const quick of [false, true]) {
      const input = { moves, from: moves.length - 2, viewer: null, quick };
      const expected = connectFourCompanion.review(input);
      const actual: MoveVerdict[] = [];
      const complete = await new Promise<boolean>((resolve) => {
        expect(
          tasks.review(input, (v) => actual.push(v), resolve)
        ).toBeFunction();
      });
      expect(complete).toBe(true);
      expect([expected.next(), expected.next()]).toEqual(actual);
    }
    const hint = await new Promise<CompanionSuggestion | null>((resolve) => {
      expect(tasks.suggest(position, resolve)).toBeFunction();
    });
    expect(hint).toEqual(connectFourCompanion.suggest(position));

    for (const strength of ['medium', 'hard'] as const) {
      let draws = 0;
      const random = () => {
        draws++;
        return 0.77;
      };
      const expected = connectFourBots.choose(position, strength, random, null);
      const count = draws;
      draws = 0;
      const action = await new Promise<string | null>((resolve) => {
        expect(tasks.reply(position, strength, random, resolve)).toBeFunction();
      });
      expect(action).toBe(expected);
      expect(draws).toBe(count);
    }
  } finally {
    release();
  }
});

test('stopping review after one verdict closes the actor and skips subsequent positions', async () => {
  const tasks = connectFourCompanion.tasks;
  if (!tasks) throw new Error('Missing analysis tasks');
  const request = { moves: history('11212'), viewer: null };
  expect(
    tasks.review(
      request,
      () => {},
      () => {}
    )
  ).toBeNull();
  let closed = false;
  let sent = 0;
  const release = installActorHost(() => {
    const [client, worker] = localPorts();
    entry(worker);
    return {
      ...client,
      post(value) {
        sent++;
        client.post(value);
      },
      close() {
        closed = true;
        client.close();
      },
    };
  });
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
          reject(new Error('unexpected completion'));
        }
      );
    });
    await Promise.resolve();
    expect(closed).toBe(true);
    expect(sent).toBe(1);
    expect(seen).toEqual([1]);
  } finally {
    release();
  }
});
