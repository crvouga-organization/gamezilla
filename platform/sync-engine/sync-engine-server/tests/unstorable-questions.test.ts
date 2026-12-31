import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { implementQuery } from '@platform/sync-engine-server/implement-query';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import * as z from 'zod';
import { openGamesDb, openResultApp } from './result-query-fixture';

const gameTitled = defineQuery({
  name: 'gameTitled',
  params: z.object({ titles: z.array(z.string()) }),
  sampleParams: { titles: ['chess'] },
  result: z.number(),
});

const titledRunner = implementQuery(gameTitled, {
  async run({ db }, { titles }) {
    if (titles.some((title) => title.includes('\0')))
      throw new Error('invalid byte sequence for encoding "UTF8": 0x00');
    await db.query(sql`SELECT id FROM games LIMIT 1`);
    return titles.length;
  },
});

// regression: a-zero-character-broke-every-question-asked-with-it
test('a question whose text the database cannot hold is turned away before anything is read', async () => {
  const db = await openGamesDb();
  const { post } = openResultApp({
    db,
    contracts: [gameTitled],
    runners: [titledRunner],
  });
  const ask = async (title: string) => {
    const { response } = await post({
      name: 'gameTitled',
      params: { titles: ['chess', title] },
    });
    return response.status;
  };
  expect(await ask('pong')).toBe('ok');
  expect(await ask('po\\u0000ng')).toBe('ok');
  expect(await ask('po\0ng')).toBe('denied');
});
