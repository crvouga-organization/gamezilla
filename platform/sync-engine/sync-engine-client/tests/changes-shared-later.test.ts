import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { LAST_MARK, MARK_WAITS_MS, NOTE_WAITS_MS } from './tally';
import { openTallyPhone, type TallyPhone } from './tally-phone';

async function withPhone(
  play: (phone: TallyPhone) => Promise<void>
): Promise<void> {
  const phone = await openTallyPhone();
  try {
    await play(phone);
  } finally {
    await phone.close();
  }
}

function marksOf(phone: TallyPhone): readonly (readonly number[])[] {
  return phone.requests.flat().map(({ args }) => args.marks);
}

function namesOf(phone: TallyPhone): readonly (readonly string[])[] {
  return phone.requests.map((sent) => sent.map(({ name }) => name));
}

async function rowsOf(phone: TallyPhone) {
  const [marks, claims] = await Promise.all([
    phone.db.query(sql<{ points: number }>`
      SELECT points FROM tally_marks ORDER BY id
    `),
    phone.db.query(sql<{ row_id: string; mutation_id: string }>`
      SELECT row_id, mutation_id FROM sync_engine_optimistic_peer_rows
      WHERE deleted_at IS NULL
    `),
  ]);
  return { marks, claims };
}

test('steps wait for each other and go as one change once nothing more was added for a while', async () => {
  await withPhone(async (phone) => {
    const first = await phone.mark(1);
    await phone.pass(4_000);
    expect(await phone.mark(2)).toBe(first);
    await phone.pass(6_000);
    expect(await phone.mark(3)).toBe(first);
    const lastStepMs = phone.nowMs();
    const { marks, claims } = await rowsOf(phone);
    expect(marks).toEqual([{ points: 3 }]);
    expect(claims.map(({ mutation_id }) => mutation_id)).toEqual([first]);

    await phone.pass(MARK_WAITS_MS - 500);
    expect(phone.requests).toEqual([]);
    await phone.pass(1_000);
    expect(phone.requests).toHaveLength(1);
    expect(phone.requests[0]).toEqual([
      expect.objectContaining({
        id: first,
        createdAtMs: lastStepMs,
        args: expect.objectContaining({
          after: 'start',
          marks: [1, 2, 3],
          pausesMs: [4_000, 6_000],
        }),
      }),
    ]);
  });
});

test('a step that asks to be shared soon goes at once and takes the earlier steps along', async () => {
  await withPhone(async (phone) => {
    const first = await phone.mark(1);
    await phone.mark(2);
    await phone.mark(LAST_MARK);
    expect(marksOf(phone)).toEqual([[1, 2, LAST_MARK]]);
    expect(await phone.mark(4)).not.toBe(first);
    await phone.pass(10_000);
    expect(phone.requests).toHaveLength(1);
  });
});

test('a change that must go now takes the waiting ones along, in order', async () => {
  await withPhone(async (phone) => {
    await phone.mark(1);
    await phone.mark(2);
    await phone.note();
    await phone.pass(NOTE_WAITS_MS - 500);
    expect(phone.requests).toEqual([]);
    await phone.letter();
    expect(namesOf(phone)).toEqual([['addMark', 'addNote', 'sendLetter']]);
  });
});

test('a short wait ends the longer wait of the changes before it', async () => {
  await withPhone(async (phone) => {
    await phone.mark(1);
    await phone.note();
    await phone.pass(NOTE_WAITS_MS + 500);
    expect(namesOf(phone)).toEqual([['addMark', 'addNote']]);
  });
});

test('a step after another change is a change of its own', async () => {
  await withPhone(async (phone) => {
    const first = await phone.mark(1);
    await phone.note();
    expect(await phone.mark(2)).not.toBe(first);
    await phone.pass(NOTE_WAITS_MS + 500);
    expect(marksOf(phone)).toEqual([[1], [], [2]]);
  });
});

test('steps of different kinds never become one change', async () => {
  await withPhone(async (phone) => {
    const first = await phone.mark(1);
    expect(await phone.mark(2, { isStroke: true })).not.toBe(first);
    await phone.mark(LAST_MARK, { isStroke: true });
    expect(namesOf(phone)).toEqual([['addMark', 'addStroke']]);
  });
});

test('the phone hardly looks at its database while changes only wait', async () => {
  await withPhone(async (phone) => {
    await phone.mark(1);
    const before = phone.readsMade();
    await phone.pass(60_000);
    expect(phone.readsMade() - before).toBeLessThanOrEqual(12);
  });
});

test('a step that continues from somewhere else is a change of its own', async () => {
  await withPhone(async (phone) => {
    const first = await phone.mark(1);
    expect(await phone.mark(2, { after: 'start' })).not.toBe(first);
    expect((await rowsOf(phone)).marks).toHaveLength(2);
  });
});

test('nothing joins a change that is on its way or was sent without an answer', async () => {
  await withPhone(async (phone) => {
    phone.setLine('broken');
    const first = await phone.mark(1);
    await phone.pass(MARK_WAITS_MS + 500);
    expect(phone.requests).toHaveLength(1);
    expect(phone.errors).toHaveLength(1);

    expect(await phone.mark(2)).not.toBe(first);
    phone.setLine('open');
    await phone.pass(20_000);
    const [failed, ...later] = phone.requests;
    for (const [retried] of later) expect(retried).toEqual(failed?.[0]);
    expect(phone.requests.at(-1)?.map(({ args }) => args.marks)).toEqual([
      [1],
      [2],
    ]);
  });
});

test('leaving the app or coming back online shares what waits', async () => {
  await withPhone(async (phone) => {
    await phone.mark(1);
    await phone.show(false);
    await phone.pass(500);
    expect(marksOf(phone)).toEqual([[1]]);

    await phone.show(true);
    await phone.connect(false);
    await phone.mark(2);
    await phone.pass(MARK_WAITS_MS / 2);
    await phone.mark(3);
    expect(marksOf(phone)).toEqual([[1]]);
    await phone.connect(true);
    await phone.pass(500);
    expect(marksOf(phone)).toEqual([[1], [2, 3]]);
  });
});

test('a restarted app shares at once what the last run left waiting or without an answer', async () => {
  await withPhone(async (phone) => {
    await phone.mark(1);
    await phone.mark(2);
    expect(phone.requests).toEqual([]);

    phone.setLine('silent');
    await phone.restart();
    await phone.pass(500);
    expect(marksOf(phone)).toEqual([[1, 2]]);
    phone.setLine('open');
    await phone.connect(false);
    await phone.restart();
    await phone.connect(true);
    await phone.pass(500);
    expect(marksOf(phone)).toEqual([
      [1, 2],
      [1, 2],
    ]);
  });
});
