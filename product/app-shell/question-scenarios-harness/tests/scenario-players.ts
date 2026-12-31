import { afterAll, beforeAll } from 'bun:test';
import type { ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import type { ScenarioOutcome } from '@platform/deterministic-scenario-shared/outcome';
import { spawnOwned } from '@platform/dev-owner-server/dev-owner-spawn';
import type { PlayAhead } from '@platform/exploratory-testing-shared/exploration-batch';
import type { Order } from './scenario-player.fixture';

const PLAYERS = 3;
const CONFIG = join(import.meta.dir, '../../../../tsconfig.json');

function startPlayer(): ChildProcess {
  return spawnOwned(
    process.execPath,
    [
      `--tsconfig-override=${CONFIG}`,
      '--conditions=browser',
      '--conditions=development',
      join(import.meta.dir, 'scenario-player.fixture.ts'),
    ],
    {
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
      serialization: 'advanced',
    }
  );
}

function answerOf(player: ChildProcess, order: Order) {
  return new Promise<ScenarioOutcome>((resolve, reject) => {
    const stopped = (code: number | null) =>
      reject(new Error(`a scenario player stopped with ${String(code)}`));
    player.once('exit', stopped);
    player.once('message', (outcome: ScenarioOutcome) => {
      player.off('exit', stopped);
      resolve(outcome);
    });
    player.send(order);
  });
}

export function playedByOthers(): PlayAhead {
  const players: ChildProcess[] = [];
  beforeAll(() => {
    players.push(...Array.from({ length: PLAYERS }, startPlayer));
  });
  afterAll(() => {
    for (const player of players) player.kill('SIGKILL');
  });
  return async (batch) => {
    const outcomes: ScenarioOutcome[] = [];
    const waiting = Array.from(
      { length: batch.runs },
      (_, run) => run
    ).values();
    await Promise.all(
      players.map(async (player) => {
        player.send({ kind: 'batch', batch } satisfies Order);
        for (const run of waiting)
          outcomes[run] = await answerOf(player, { kind: 'play', run });
      })
    );
    return Array.from({ length: batch.runs }, (_, run) =>
      present(outcomes[run], 'the outcome of a played scenario')
    );
  };
}
