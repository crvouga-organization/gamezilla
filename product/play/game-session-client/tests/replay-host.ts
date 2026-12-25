import { installActorHost } from '@platform/actor-shared/actor';
import { envelope, localPorts } from '@platform/actor-shared/actor-protocol';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import { flush } from 'solid-js';
import { replayActorEntry } from '../src/replay-actor';

export function replayHost(rules: TurnGames) {
  const queue: (() => void)[] = [];
  const sent: unknown[] = [];
  let closed = 0;
  let fail = () => {};
  const uninstall = installActorHost((name) => {
    if (name !== 'game-replay') return null;
    const [client, worker] = localPorts((deliver) => queue.push(deliver));
    fail = worker.close;
    replayActorEntry(rules)(worker);
    return {
      ...client,
      post(message) {
        const frame = envelope(message);
        if (frame?.kind === 'ask') sent.push(frame.data);
        client.post(message);
      },
      close() {
        closed++;
        client.close();
      },
    };
  });
  async function deliver() {
    for (const send of queue.splice(0)) send();
    for (let turn = 0; turn < 16; turn++) await Promise.resolve();
    flush();
  }
  return {
    uninstall,
    sent,
    closed: () => closed,
    fail: () => fail(),
    deliver,
    drain: async () => {
      for (let i = 0; i < 100 && queue.length; i++) await deliver();
      if (queue.length) throw new Error('Actor did not drain');
    },
  };
}
