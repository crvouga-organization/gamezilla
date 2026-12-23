import { scenarioAction } from '@libs/harness-ts/actor-ui';
import type { ProductHarness } from '@libs/harness-ts/harness';
import { localHourAt } from '@libs/synthetic-population-shared-ts/daily-schedule';
import {
  type Persona,
  parsePersona,
} from '@libs/synthetic-population-shared-ts/persona';
import sql, { join } from '@pkgs/sql-root-shared-ts/sql';
import { givenDesiredSyntheticPopulation } from './observatory-actions';
import {
  deployedWorkerHeartbeat,
  markDeviceConnected,
  markDeviceDisconnected,
  markHeldBrowsing,
  markHeldPlaying,
  runDeployedWorker,
} from './population-worker';

const RHYTHM_USERS = ['Cedar', 'Maple', 'Birch'] as const;

type Row = {
  id: string;
  username: string;
  personality: unknown;
  kept_away_since: string | Date | null;
};

function rows(s: ProductHarness): Promise<Row[]> {
  return new Promise<Row[]>((resolve) => {
    resolve(
      s.harness.serverSql.sqlClient.query(
        sql<Row>`SELECT id, username, personality, kept_away_since FROM population_users WHERE deleted_at IS NULL ORDER BY created_at, id`
      )
    );
  });
}
function personaOf(row: Row): Persona {
  const raw = row.personality;
  const persona = parsePersona(typeof raw === 'string' ? JSON.parse(raw) : raw);
  if (persona === null) throw new Error(`${row.username} has no persona`);
  return persona;
}
async function rowNamed(s: ProductHarness, name: string): Promise<Row> {
  const row = (await rows(s)).find((candidate) => candidate.username === name);
  if (row === undefined) throw new Error(`No Synthetic User is called ${name}`);
  return row;
}

async function setDay(s: ProductHarness, name: string, on: boolean) {
  const row = await rowNamed(s, name);
  const persona = personaOf(row);
  const zone = persona.dailySchedule.timeZone;
  const hour = Math.floor(localHourAt(zone, s.harness.clock.now()));
  const dailySchedule = on
    ? { timeZone: zone, startHour: hour, endHour: (hour + 4) % 24 }
    : { timeZone: zone, startHour: (hour + 1) % 24, endHour: hour };
  await s.harness.serverSql.sqlClient.run(
    sql`UPDATE population_users SET personality = ${JSON.stringify({ ...persona, dailySchedule })} WHERE id = ${row.id}`
  );
}

export const givenDailyRhythm = scenarioAction({
  name: 'givenDailyRhythm',
  act: async (s, desired: number) => {
    await Promise.resolve(
      givenDesiredSyntheticPopulation.act(s, RHYTHM_USERS.length)
    );
    await deployedWorkerHeartbeat(s);
    const db = s.harness.serverSql.sqlClient;
    const provisioned = await rows(s);
    const renames = RHYTHM_USERS.map((name, index) => {
      const row = provisioned[index];
      if (row === undefined)
        throw new Error('The population was not provisioned');
      return { id: row.id, name };
    });
    if (renames.length > 0) {
      const cases = renames.map(
        (item) => sql`WHEN ${item.id} THEN ${item.name}`
      );
      await db.run(sql`
        UPDATE population_users
        SET username = CASE id ${join(cases, ' ')} ELSE username END
        WHERE id IN (${join(renames.map((item) => item.id))})
      `);
    }
    for (const { name } of renames) {
      await setDay(s, name, false);
    }
    await Promise.resolve(givenDesiredSyntheticPopulation.act(s, desired));
    runDeployedWorker(s, true);
  },
});

export const dayBegins = scenarioAction({
  name: 'dayBegins',
  act: (s, name: string) => setDay(s, name, true),
});

export const deviceConnection = scenarioAction({
  name: 'deviceConnection',
  act: async (s, name: string, connected: boolean) => {
    const id = (await rowNamed(s, name)).id;
    if (connected) markDeviceConnected(s, id);
    else markDeviceDisconnected(s, id);
  },
});

export const dayEnds = scenarioAction({
  name: 'dayEnds',
  act: (s, name: string) => setDay(s, name, false),
});

export const playsGame = scenarioAction({
  name: 'playsGame',
  act: async (s, name: string, playing: boolean) => {
    const id = (await rowNamed(s, name)).id;
    if (playing) await markHeldPlaying(s, id);
    else await markHeldBrowsing(s, id);
  },
});
