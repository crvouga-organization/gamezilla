import { assert } from '@platform/assert-shared/singleton';
import sql, { join } from '@platform/sql-shared/sql';
import {
  actorUi,
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  actorLocalSql,
  playerIdOf,
} from '@product/test-world-harness/identity';
import { bringToFront } from '@product/test-world-harness/observations';
import { present } from './present-value';

const ANSWERS = {
  sent: 'multiplayer-report-sent',
  refused: 'multiplayer-report-error',
} as const;

type ReportAnswer = {
  readonly answer: keyof typeof ANSWERS;
  readonly text: string;
};

async function identity(s: ProductHarness, actor: string): Promise<string> {
  return present(await playerIdOf(s, actor), `${actor}'s player identity`);
}

export const reportMatchedOpponent = scenarioAction({
  name: 'reportMatchedOpponent',
  act: async (s, actor: string) => {
    await bringToFront(s, actor);
    const ui = await actorUi(s, actor);
    await ui.get('multiplayer-report').tap();
    await ui.get('multiplayer-report-send').tap();
    await pollUntil(s, () => reportAnswer(s, actor), {
      maxMs: 5000,
      stepMs: 1,
      description: `the answer to ${actor}'s report`,
    });
  },
});

export async function reportAnswer(
  s: ProductHarness,
  actor: string
): Promise<ReportAnswer | null> {
  const ui = await actorUi(s, actor);
  for (const answer of ['sent', 'refused'] as const) {
    const shown = ui.get(ANSWERS[answer]);
    if (await shown.isVisible())
      return { answer, text: (await shown.text()) ?? '' };
  }
  return null;
}

export const givenSentReports = scenarioAction({
  name: 'givenSentReports',
  act: async (s, actor: string, count: number) => {
    assert.inRange(count, 1, 100, 'a handful of reports');
    const reporter = await identity(s, actor);
    const now = new Date(s.harness.clock.now()).toISOString();
    const places = Array.from({ length: count }, (_, index) => index);
    await s.harness.serverSql.sqlClient.run(sql`
      INSERT INTO chess_multiplayer_reports
        (id, game_id, reporter_id, subject_id, created_at, updated_at)
      VALUES ${join(
        places.map(
          (place) =>
            sql`(${`earlier-report-${place}`}, ${`earlier-game-${place}`}, ${reporter},
              ${`earlier-opponent-${place}`}, ${now}, ${now})`
        )
      )}`);
  },
});

export async function reportsAbout(s: ProductHarness, actor: string) {
  const subject = await identity(s, actor);
  return s.harness.serverSql.sqlClient.query(sql<{
    readonly reporter_id: string;
    readonly game_id: string;
  }>`SELECT reporter_id, game_id FROM chess_multiplayer_reports
    WHERE subject_id = ${subject} ORDER BY created_at, id`);
}

export async function holdsReports(
  s: ProductHarness,
  actor: string
): Promise<boolean> {
  const db = present(actorLocalSql(s, actor), `${actor}'s device data`);
  const tables = await db.query(sql<{ readonly name: string }>`
    SELECT name FROM sqlite_master
    WHERE type = 'table' AND name = 'chess_multiplayer_reports'`);
  if (tables.length === 0) return false;
  const rows = await db.query(
    sql<{ readonly id: string }>`
      SELECT id FROM chess_multiplayer_reports ORDER BY id LIMIT 1`
  );
  return rows.length > 0;
}
