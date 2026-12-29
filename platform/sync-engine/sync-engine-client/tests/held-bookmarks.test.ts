import { describe, expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { migrateLocalSchema } from '@platform/sync-engine-client/local-schema-migrate';
import { invalidateTableColumnsCache } from '@platform/sync-engine-client/merge-upsert';
import { NO_BOOKMARK_YET } from '@platform/sync-engine-shared/bookmark';
import {
  day,
  errand,
  localSchema,
  openPhone,
  type Phone,
  token,
} from './errand-list';

const OLD = errand('old', day(1));
const RUNNING = errand('running', day(2), 'open');
const RECENT = errand('recent', day(10));
const LATEST = errand('latest', day(12));

async function openAnswered(): Promise<Phone> {
  const phone = await openPhone();
  await phone.answered(undefined, [OLD, RUNNING, RECENT], token(day(5)));
  return phone;
}

describe('a list asked for again', () => {
  test('starts from its bookmark and names what is still open', async () => {
    await using phone = await openAnswered();
    expect((await phone.asks())?.bookmark).toBe(`${token(day(5))} running`);
  });

  test('says what it holds once the last answer began at a bookmark', async () => {
    await using phone = await openAnswered();
    const asked = await phone.asks();
    expect(asked?.lastHash).toBeUndefined();
    await phone.answered(asked, [RUNNING, RECENT], token(day(5)));
    expect((await phone.asks())?.lastHash).toBeDefined();
  });

  test('keeps the entries behind the bookmark', async () => {
    await using phone = await openAnswered();
    await phone.answered(
      await phone.asks(),
      [RUNNING, RECENT, LATEST],
      token(day(11))
    );
    expect(await phone.holds()).toEqual(['latest', 'old', 'recent', 'running']);
    expect((await phone.asks())?.bookmark).toBe(`${token(day(11))} running`);
  });

  test('no longer names an entry that has ended', async () => {
    await using phone = await openAnswered();
    const ended = errand('running', day(2));
    await phone.answered(await phone.asks(), [ended, RECENT], token(day(5)));
    expect((await phone.asks())?.bookmark).toBe(token(day(5)));
  });

  test('is asked for in full after an answer without a bookmark', async () => {
    await using phone = await openAnswered();
    await phone.answered(await phone.asks(), [RUNNING, RECENT]);
    expect((await phone.asks())?.bookmark).toBe(NO_BOOKMARK_YET);
  });
});

describe('a list is asked for in full', () => {
  const asksInFull = async (phone: Phone, actor?: string) => {
    const asked = await phone.asks(actor);
    expect(asked?.bookmark).toBe(NO_BOOKMARK_YET);
    expect(asked?.lastHash).toBeUndefined();
  };

  test('the first time, by a device that takes bookmarks', async () => {
    await using phone = await openPhone();
    await asksInFull(phone);
  });

  test('for another account', async () => {
    await using phone = await openAnswered();
    await asksInFull(phone, 'bob');
  });

  test('after its table gained a column', async () => {
    await using phone = await openAnswered();
    await phone.db.run(sql`ALTER TABLE errands ADD COLUMN place TEXT`);
    invalidateTableColumnsCache(phone.db);
    await asksInFull(phone);
  });

  test('while an entry written here is neither waiting nor confirmed', async () => {
    await using phone = await openAnswered();
    await phone.wrote(errand('mine', day(3)), 'settled');
    await asksInFull(phone);
  });

  test('after access was refused', async () => {
    await using phone = await openAnswered();
    await phone.refused();
    await asksInFull(phone);
  });

  test('after its table was lost and built again', async () => {
    await using phone = await openAnswered();
    await phone.db.run(sql`DROP TABLE errands`);
    await migrateLocalSchema(phone.db, localSchema);
    await asksInFull(phone);
  });

  test('when the app was closed while its table was built again', async () => {
    await using phone = await openAnswered();
    await phone.db.run(sql`DROP TABLE errands`);
    const closed = new Error('closed');
    const attempt = migrateLocalSchema(phone.db, localSchema, {
      onLocalMigratePhase(phase) {
        if (phase === 'afterEnsure') throw closed;
      },
    });
    await expect(attempt).rejects.toThrow('closed');
    await migrateLocalSchema(phone.db, localSchema);
    await asksInFull(phone);
  });
});

test('a change still waiting here does not lose the bookmark', async () => {
  await using phone = await openAnswered();
  await phone.wrote(errand('mine', day(3)), 'waiting');
  expect((await phone.asks())?.bookmark).toBe(`${token(day(5))} running`);
});

describe('an answer that began at a bookmark', () => {
  test('does not remove an entry written here that it cannot contain', async () => {
    await using phone = await openAnswered();
    const asked = await phone.asks();
    await phone.wrote(errand('mine', day(3)), 'settled');
    await phone.answered(asked, [RUNNING, RECENT], token(day(5)));
    expect(await phone.holds()).toContain('mine');
  });

  test('is not used once access was refused', async () => {
    await using phone = await openAnswered();
    const asked = await phone.asks();
    await phone.refused();
    await phone.answered(asked, [LATEST], token(day(11)));
    expect(await phone.holds()).not.toContain('latest');
    expect(phone.askedAgain).toEqual(['errands']);
  });

  test('is not used once the bookmark was forgotten', async () => {
    await using phone = await openAnswered();
    const asked = await phone.asks();
    await phone.wrote(errand('mine', day(3)), 'settled');
    await phone.otherListAnswered([RECENT]);
    expect(await phone.holds()).not.toContain('mine');
    await phone.answered(asked, [LATEST], token(day(11)));
    expect(await phone.holds()).not.toContain('latest');
    expect(phone.askedAgain).toEqual(['errands']);
    expect((await phone.asks())?.bookmark).toBe(NO_BOOKMARK_YET);
  });
});

test('a whole answer that removes an unconfirmed entry ends every bookmark', async () => {
  await using phone = await openAnswered();
  await phone.wrote(errand('mine', day(3)), 'settled');
  await phone.otherListAnswered([OLD, RUNNING, RECENT]);
  expect(await phone.holds()).toEqual(['old', 'recent', 'running']);
  expect((await phone.asks())?.bookmark).toBe(NO_BOOKMARK_YET);
});
