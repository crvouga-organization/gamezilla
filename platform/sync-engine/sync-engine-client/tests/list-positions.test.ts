import { expect, test } from 'bun:test';
import {
  ListPositions,
  type OwnSave,
} from '@platform/sync-engine-snapshots-client/list-positions';

const ME = 'user:me';
const SPACE = 'room:space';
const CONFIG = 'system:client_config';
const LISTS = {
  notes: [ME],
  spaces: [ME, SPACE],
  settings: [CONFIG],
} as const;
type ListName = keyof typeof LISTS;
const NAMES = ['notes', 'spaces', 'settings'] as const;
const CODE = 'code-1';

function named(name: ListName) {
  return { scope: name, name };
}

function numbers(entries: Readonly<Record<string, string>>) {
  return new Map(Object.entries(entries));
}

const FIRST_NUMBERS = numbers({ [ME]: '5', [SPACE]: '2', [CONFIG]: '9' });

function openWith(positions = new ListPositions(() => undefined)) {
  positions.follow(
    new Map(NAMES.map((name) => [name, { name, topics: new Set(LISTS[name]) }]))
  );
  return positions;
}

function answered(positions = openWith()) {
  positions.place(FIRST_NUMBERS);
  positions.ask(NAMES.map(named));
  for (const name of NAMES) positions.confirm(name, 1_000);
  return positions;
}

function late(positions: ListPositions, since = positions.moment()) {
  return NAMES.filter((name) => positions.isLateSince(since, name));
}

function save(
  rows: OwnSave['rows'],
  numberOfMine: string,
  holders: readonly ListName[] = ['notes', 'spaces']
): OwnSave {
  return {
    numbers: { [ME]: numberOfMine },
    rows,
    holds: ({ scope }) => holders.some((name) => name === scope),
  };
}

function push(
  positions: ListPositions,
  change: {
    readonly number: string;
    readonly rows: Readonly<Record<string, readonly { id: string }[]>>;
    readonly shownIn: readonly ListName[];
    readonly incomplete?: readonly ListName[];
  }
) {
  const saves = positions.saves;
  positions.hear(ME, change.number);
  positions.applied({
    topic: ME,
    number: change.number,
    saves,
    rows: change.rows,
    shownIn: change.shownIn,
    isComplete: (scope) =>
      !(change.incomplete ?? []).some((name) => name === scope),
  });
  positions.pass(ME, change.number, ({ name }) =>
    change.shownIn.some((shown) => shown === name)
  );
}

test('an answered list stays current until a number it follows is raised', () => {
  const positions = answered();
  expect(NAMES.map((name) => positions.isBehind(name))).toEqual([
    false,
    false,
    false,
  ]);
  expect(positions.place(FIRST_NUMBERS)).toEqual([]);
  expect(late(positions)).toEqual([]);

  const ahead = positions.place(
    numbers({ [ME]: '5', [SPACE]: '3', [CONFIG]: '9' })
  );
  expect(ahead).toEqual([SPACE]);
  expect(late(positions)).toEqual(['spaces']);

  positions.ask([named('spaces')]);
  expect(late(positions)).toEqual([]);
  positions.confirm('spaces', 2_000);
  expect(late(positions)).toEqual([]);
  expect(positions.answeredAt('spaces')).toBe(2_000);
});

test('an answer only covers the numbers known when its question left', () => {
  const positions = answered();
  positions.ask([named('notes')]);
  positions.place(numbers({ [ME]: '6', [SPACE]: '2', [CONFIG]: '9' }));
  positions.confirm('notes', 2_000);
  expect(late(positions)).toEqual(['notes', 'spaces']);
});

test('a list is only current while every topic it follows is watched', () => {
  const positions = answered();
  expect(positions.isPlaced('spaces')).toBe(true);
  positions.place(numbers({ [ME]: '5', [CONFIG]: '9' }));
  expect(positions.isPlaced('spaces')).toBe(false);
  expect(positions.isPlaced('notes')).toBe(true);
  positions.lose();
  expect(NAMES.map((name) => positions.isPlaced(name))).toEqual([
    false,
    false,
    false,
  ]);
});

test('a change shown in full moves every list on its topic along', () => {
  const positions = answered();
  push(positions, {
    number: '6',
    rows: { notes: [{ id: 'n1' }] },
    shownIn: ['notes'],
  });
  expect(late(positions)).toEqual([]);
  expect(positions.isBehind('notes')).toBe(false);
  expect(positions.isBehind('spaces')).toBe(false);
});

test('a change that may miss rows leaves its list unsure, not late', () => {
  const positions = answered();
  push(positions, {
    number: '6',
    rows: { notes: [{ id: 'n1' }] },
    shownIn: ['notes'],
    incomplete: ['notes'],
  });
  expect(late(positions)).toEqual([]);
  expect(positions.isBehind('notes')).toBe(true);
  expect(positions.isBehind('spaces')).toBe(false);
});

test('a skipped number on a watched topic counts as a missing change', () => {
  const positions = answered();
  expect(positions.hear(ME, '6')).toEqual({ isMissing: false });
  expect(positions.hear(ME, '6')).toEqual({ isMissing: false });
  expect(positions.hear(ME, '8')).toEqual({ isMissing: true });
  positions.lose();
  expect(positions.hear(ME, '10')).toEqual({ isMissing: false });
});

test('an own save leaves its lists owed until its rows come back', () => {
  const positions = answered();
  const saved = positions.saving();
  expect(positions.recordOf('notes')).toBeNull();
  expect(saved(save({ notes: ['n1'] }, '6', ['notes']))).toEqual({
    isAlreadyTold: false,
  });
  expect(late(positions)).toContain('notes');
  expect(positions.recordOf('notes')).toBeNull();
  push(positions, {
    number: '6',
    rows: { notes: [{ id: 'n1' }] },
    shownIn: ['notes'],
  });
  expect(late(positions)).toEqual([]);
  expect(positions.recordOf('notes')?.numbers).toEqual(numbers({ [ME]: '6' }));
});

test('a refused or failed save owes nothing', () => {
  const positions = answered();
  expect(positions.saving()(null)).toEqual({ isAlreadyTold: false });
  expect(late(positions)).toEqual([]);
  expect(positions.recordOf('notes')).not.toBeNull();
});

test('a save whose rows are unknown is settled by an answer asked after it', () => {
  const positions = answered();
  positions.ask([named('notes')]);
  positions.saving()(save(null, '6', ['notes']));
  positions.confirm('notes', 2_000);
  expect(late(positions)).toContain('notes');
  positions.ask([named('notes')]);
  positions.confirm('notes', 3_000);
  expect(late(positions)).not.toContain('notes');
});

test('a push that arrives before the answer of its save is recognised', () => {
  const positions = answered();
  const saved = positions.saving();
  positions.hear(ME, '6');
  expect(saved(save({ notes: ['n1'] }, '6', ['notes']))).toEqual({
    isAlreadyTold: true,
  });
  expect(late(positions)).toContain('notes');
  positions.repay({ notes: [{ id: 'n1' }] }, positions.saves);
  positions.applied({
    topic: ME,
    number: '6',
    saves: positions.saves,
    rows: {},
    shownIn: ['notes'],
    isComplete: () => true,
  });
  expect(late(positions)).not.toContain('notes');
});

test('an older image of a row is not taken for the answer to a later save', () => {
  const positions = answered();
  positions.saving()(save({ notes: ['n1'] }, '7', ['notes']));
  const row = { table: 'notes', id: 'n1' };
  expect(positions.isOwedLater(ME, '6', row)).toBe(true);
  expect(positions.isOwedLater(ME, '7', row)).toBe(false);
  expect(positions.isOwedLater(ME, '6', { ...row, id: 'n2' })).toBe(false);
});

test('what was known at the last visit is taken up again, with its code', () => {
  const before = answered();
  const record = before.recordOf('spaces');
  expect(record).toEqual({
    scope: 'spaces',
    name: 'spaces',
    answeredAtMs: 1_000,
    numbers: numbers({ [ME]: '5', [SPACE]: '2' }),
  });
  if (record === null) throw new Error('no record');
  const positions = new ListPositions(() => undefined);
  positions.recall([{ ...record, code: CODE }]);
  openWith(positions);
  expect(positions.isAnswered('spaces')).toBe(true);
  expect(positions.isAnswered('notes')).toBe(false);
  expect(positions.recalledCodeOf('spaces')).toBe(CODE);
  positions.place(FIRST_NUMBERS);
  expect(positions.isBehind('spaces')).toBe(false);
  positions.place(numbers({ [ME]: '6', [SPACE]: '2', [CONFIG]: '9' }));
  expect(positions.isBehind('spaces')).toBe(true);
});

// regression: a-restored-database-hides-changes-from-devices-that-knew-more
test('numbers that stay lower than the known ones are believed at the second look', () => {
  const positions = answered();
  const restored = numbers({ [ME]: '3', [SPACE]: '2', [CONFIG]: '9' });
  positions.ask([named('notes')]);
  expect(positions.seen(restored)).toEqual([]);
  expect(late(positions)).toEqual([]);

  expect(positions.seen(restored)).toEqual([ME]);
  expect(late(positions)).toEqual(['notes', 'spaces']);
  positions.confirm('notes', 2_000);
  expect(late(positions)).toEqual(['notes', 'spaces']);
  expect(positions.recordOf('spaces')).toBeNull();

  positions.ask([named('notes'), named('spaces')]);
  positions.confirm('notes', 3_000);
  positions.confirm('spaces', 3_000);
  expect(late(positions)).toEqual([]);
  expect(positions.recordOf('notes')?.numbers).toEqual(numbers({ [ME]: '3' }));
  expect(positions.hear(ME, '4')).toEqual({ isMissing: false });
  expect(
    positions.place(numbers({ [ME]: '5', [SPACE]: '2', [CONFIG]: '9' }))
  ).toEqual([ME]);
});

test('a look that crossed an own save does not count as numbers going back', () => {
  const positions = answered();
  const saves = (number: string) => {
    positions.saving()(save({ notes: ['n1'] }, number, ['notes']));
    push(positions, {
      number,
      rows: { notes: [{ id: 'n1' }] },
      shownIn: ['notes'],
    });
  };
  saves('6');
  expect(positions.seen(FIRST_NUMBERS)).toEqual([]);
  saves('7');
  expect(
    positions.seen(numbers({ [ME]: '6', [SPACE]: '2', [CONFIG]: '9' }))
  ).toEqual([]);
  expect(late(positions)).toEqual([]);
});

// regression: an-old-reading-placed-again-reloads-everything
test('numbers read when the link opened are not news when they are placed again', () => {
  const positions = answered();
  positions.saving()(save({ notes: ['n1'] }, '6', ['notes']));
  push(positions, {
    number: '6',
    rows: { notes: [{ id: 'n1' }] },
    shownIn: ['notes'],
  });
  for (let space = 3; space < 6; space += 1)
    positions.place(
      numbers({ [ME]: '5', [SPACE]: String(space), [CONFIG]: '9' })
    );
  expect(late(positions)).toEqual(['spaces']);
  expect(positions.seen(FIRST_NUMBERS)).toEqual([]);
});

test('a query is apart from a change only when every list of it follows other topics', () => {
  const positions = openWith();
  const apartFrom = (topic: string) => [
    ...positions.namesFollowingNone(new Set([topic])),
  ];
  expect(apartFrom(CONFIG)).toEqual(['notes', 'spaces']);
  expect(apartFrom(ME)).toEqual(['settings']);

  positions.ask([{ scope: 'notes of a new screen', name: 'notes' }]);
  expect(apartFrom(CONFIG)).toEqual(['spaces']);
});

test('a first placement covered by the snapshot needs no second read', () => {
  const p = openWith();
  p.ask(NAMES.map(named));
  p.place(FIRST_NUMBERS);
  p.confirm('notes', 1000, { topic: ME, number: '5' });
  p.confirm('spaces', 1000, { topic: ME, number: '5' });
  p.confirm('settings', 1000);
  expect(late(p)).toEqual(['spaces', 'settings']);
  p.hear(ME, '6');
  expect(late(p)).toEqual([...NAMES]);
});

test('a newer push during snapshot delivery still requires a read', () => {
  const p = openWith();
  p.ask([named('notes')]);
  p.place(FIRST_NUMBERS);
  p.hear(ME, '6');
  p.confirm('notes', 1000, { topic: ME, number: '5' });
  expect(late(p)).toEqual(['notes']);
});

const firstSnapshot = { topic: ME, number: '5' };

function answerBeforePlacement() {
  const p = openWith();
  p.ask([named('notes')]);
  p.confirm('notes', 1_000, firstSnapshot);
  return p;
}

test('a snapshot applied before the socket opens covers only its matching first placement', () => {
  const p = new ListPositions(() => undefined);
  p.ask(NAMES.map(named));
  openWith(p);
  p.confirm('notes', 1_000, firstSnapshot);
  p.confirm('spaces', 1_000, firstSnapshot);
  p.confirm('settings', 1_000);
  p.unanswered(NAMES);
  expect(p.recordOf('notes')?.numbers.get(ME)).toBe('0');
  expect(p.moment().numbers.has(ME)).toBe(false);
  p.takeUnsaved();

  expect(p.place(FIRST_NUMBERS)).toEqual([ME, SPACE, CONFIG]);
  expect(p.isBehind('notes')).toBe(false);
  expect(late(p)).toEqual(['spaces', 'settings']);
  expect(p.recordOf('notes')?.numbers.get(ME)).toBe('5');
  expect(p.takeUnsaved()).toEqual(['notes', 'spaces']);
  p.hear(ME, '6');
  expect(late(p)).toEqual([...NAMES]);
});

test('a snapshot cannot cover a different first number or a later matching number', () => {
  for (const first of [numbers({ [ME]: '4' }), numbers({ [CONFIG]: '9' })]) {
    const p = answerBeforePlacement();
    p.place(first);
    p.place(FIRST_NUMBERS);
    expect(late(p)).toEqual(['notes']);
  }
  const changed = answerBeforePlacement();
  changed.place(numbers({ [ME]: '6' }));
  expect(late(changed)).toEqual(['notes']);
});

test('a dropped subscription, lost link or new question discards unplaced evidence', () => {
  const dropped = answerBeforePlacement();
  dropped.follow(new Map());
  openWith(dropped);
  const lost = answerBeforePlacement();
  lost.lose();
  const replaced = answerBeforePlacement();
  replaced.ask([named('notes')]);
  replaced.confirm('notes', 2_000);
  const stopped = answerBeforePlacement();
  stopped.unanswered('all');
  const looked = answerBeforePlacement();
  looked.seen(FIRST_NUMBERS);
  for (const p of [dropped, lost, replaced, stopped, looked]) {
    p.place(FIRST_NUMBERS);
    expect(late(p)).toEqual(['notes']);
  }
});

test('the initial question must still belong to the same live subscription when answered', () => {
  const lost = openWith();
  const dropped = openWith();
  const wrongName = openWith();
  lost.ask([named('notes')]);
  dropped.ask([named('notes')]);
  wrongName.ask([{ scope: 'notes', name: 'spaces' }]);
  lost.lose();
  dropped.follow(new Map());
  openWith(dropped);
  for (const p of [lost, dropped, wrongName]) {
    p.confirm('notes', 1_000, firstSnapshot);
    p.place(FIRST_NUMBERS);
    expect(late(p)).toEqual(['notes']);
  }
});

test('a recalled list cannot inherit a forgotten snapshot awaiting placement', () => {
  const forgotten = answerBeforePlacement();
  forgotten.forget('notes');
  const reset = answerBeforePlacement();
  reset.reset();
  for (const p of [forgotten, reset]) {
    p.recall([
      {
        ...named('notes'),
        code: CODE,
        answeredAtMs: 500,
        numbers: numbers({ [ME]: '0' }),
      },
    ]);
    openWith(p);
    p.place(FIRST_NUMBERS);
    expect(late(p)).toEqual(['notes']);
    expect(p.recordOf('notes')?.numbers.get(ME)).toBe('0');
  }
});

test('only a live question for a followed topic can supply a snapshot', () => {
  const unasked = openWith();
  unasked.ask([named('notes')]);
  unasked.confirm('notes', 1_000);
  unasked.confirm('notes', 2_000, firstSnapshot);
  const unfollowed = new ListPositions(() => undefined);
  unfollowed.ask([named('notes')]);
  unfollowed.confirm('notes', 1_000, firstSnapshot);
  openWith(unfollowed);
  const unrelated = openWith();
  unrelated.ask([named('notes')]);
  unrelated.confirm('notes', 1_000, { topic: CONFIG, number: '9' });
  const cancelled = openWith();
  cancelled.ask([named('notes')]);
  cancelled.unanswered(['notes']);
  cancelled.confirm('notes', 1_000, firstSnapshot);
  expect(cancelled.isAnswered('notes')).toBe(false);
  const known = openWith();
  known.hear(ME, '4');
  known.ask([named('notes')]);
  known.confirm('notes', 1_000, firstSnapshot);
  for (const p of [unasked, unfollowed, unrelated, known]) {
    p.place(FIRST_NUMBERS);
    expect(late(p)).toEqual(['notes']);
  }
});

test('an intervening push or own save still requires reconciliation', () => {
  const pushed = answerBeforePlacement();
  pushed.hear(ME, '6');
  const matching = answerBeforePlacement();
  matching.hear(ME, '5');
  const saved = answerBeforePlacement();
  saved.saving()(save({ notes: ['n1'] }, '5', ['notes']));
  for (const p of [pushed, matching, saved]) {
    p.place(FIRST_NUMBERS);
    expect(late(p)).toEqual(['notes']);
  }
  expect(saved.recordOf('notes')).toBeNull();
});
