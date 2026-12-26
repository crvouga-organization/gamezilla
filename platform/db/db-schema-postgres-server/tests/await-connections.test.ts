import { expect, test } from 'bun:test';
import { awaitConnections } from './await-connections';

const refusal = () =>
  new Error(
    'Command failed: psql\npsql: error: connection to server on socket "/tmp/pg-drill-x/.s.PGSQL.5432" failed: FATAL:  the database system is not accepting connections\nDETAIL:  Hot standby mode is disabled.'
  );

function pauses() {
  const waited: number[] = [];
  return {
    waited,
    pause: async (ms: number) => {
      waited.push(ms);
    },
  };
}

test('a cluster still replaying WAL is retried until it accepts connections', async () => {
  const { waited, pause } = pauses();
  let refusals = 3;
  const result = await awaitConnections(() => {
    if (refusals-- > 0) throw refusal();
    return 'ready';
  }, pause);
  expect(result).toBe('ready');
  expect(waited).toEqual([100, 100, 100]);
});

test('a cluster that never accepts connections fails with its last refusal', async () => {
  const { waited, pause } = pauses();
  let attempts = 0;
  await expect(
    awaitConnections(
      () => {
        attempts += 1;
        throw refusal();
      },
      pause,
      5
    )
  ).rejects.toThrow(/not accepting connections/);
  expect(attempts).toBe(5);
  expect(waited).toHaveLength(5);
});

test('any other failure is raised at once', async () => {
  const { waited, pause } = pauses();
  let attempts = 0;
  await expect(
    awaitConnections(() => {
      attempts += 1;
      throw new Error('psql: error: role "drill" does not exist');
    }, pause)
  ).rejects.toThrow(/does not exist/);
  expect(attempts).toBe(1);
  expect(waited).toEqual([]);
});
