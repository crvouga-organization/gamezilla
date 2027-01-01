import { expect, test } from 'bun:test';
import type { Entry } from '@product/chess-study-client/study-book';
import { START } from '@product/chess-study-client/study-lines';
import { exportStudy } from '@product/chess-study-client/study-pgn';
import { fireEvent } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { chessSavedKv } from '../src/chess-saved-preferences.example';
import { branch, note } from './study-fixture';
import { controls, session } from './study-view';

const main = { ...branch('e2e4', 'e7e5', 'g1f3'), lineName: 'Open game' };
const other = { ...branch('e2e4', 'e7e5', 'f1c4'), lineName: 'Bishop attack' };

async function library(entries: Entry[], result?: Entry) {
  const kv = chessSavedKv({});
  const seed = await session(kv);
  expect(seed.book.importStudy(entries)).toBeUndefined();
  flush();
  if (result) seed.book.save(result);
  flush();
  seed.close();
  const current = controls(kv);
  const { view, details } = current;
  await details();

  const search = (value: string) => {
    fireEvent.input(
      view.getByRole('searchbox', { name: 'Search saved lines' }),
      {
        target: { value },
      }
    );
    flush();
  };
  return { ...current, search };
}

test('search past the first page by name or SAN, reset empty results and keep practice results out of rehearsal', async () => {
  const { view, search, click } = await library(
    [branch('d2d4'), branch('c2c4'), branch('g1f3'), main, other],
    { ...branch('e2e4', 'e7e5', 'f1c4'), result: 'retry' }
  );
  try {
    expect(view.queryByText('Bishop attack')).toBeNull();
    search('  BISHOP   atTack ');
    expect(view.getByText('1 of 6 saved lines')).toBeTruthy();
    expect(view.getByText('Bishop attack')).toBeTruthy();
    search('  E5   bc4 ');
    expect(view.getByText('2 of 6 saved lines')).toBeTruthy();
    expect(view.getByText('Practice matching variations (1)')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Retry e4 e5 Bc4' })).toBeTruthy();
    search('unknown');
    expect(view.getByText('No saved lines match these filters.')).toBeTruthy();
    expect(view.queryByText('Play as White')).toBeNull();
    expect(view.queryByText('Show more')).toBeNull();
    click('Reset filters');
    expect(view.getByRole('searchbox')).toHaveValue('');
    click('Show more');
    expect(view.getByText('Bishop attack')).toBeTruthy();
    view.getByTestId('study-lines-close').click();
    flush();
    await view.openTools('Train');
    click('Play as White');
    expect(view.getByText('0 of 5 variations mastered')).toBeTruthy();
  } finally {
    view.unmount();
  }
});

test('a filtered run rejects hidden siblings and keeps the same side across starting positions', async () => {
  const reply = {
    ...branch('g8f6', 'd2d4'),
    position: START.replace(' w ', ' b '),
    lineName: 'Knight attack',
  };
  const {
    view,
    move,
    search,
    click,
    reply: respond,
    kv,
  } = await library([main, other, reply]);
  try {
    search('attack');
    click('Play as White');
    expect(view.getByText('0 of 2 variations mastered')).toBeTruthy();
    move('e2e4');
    respond();
    move('g1f3');
    expect(view.getByText(/No remaining line follows Nf3/)).toBeTruthy();
    move('f1c4');
    click('Retry line');
    move('e2e4');
    respond();
    move('f1c4');
    click('Next variation');
    expect(view.getByText('White to move')).toBeTruthy();
    move('d2d4');
    expect(view.getByText('All variations complete!')).toBeTruthy();
  } finally {
    view.unmount();
  }
  const saved = await session(kv);
  try {
    expect(saved.book.entries()[0]).toEqual(main);
    for (const line of saved.book.entries().slice(1))
      expect(line.training).toEqual({ white: 'mastered' });
  } finally {
    saved.close();
  }
});

test('unfinished lines respect color, exclude one-move replies and narrow a SAN search', async () => {
  const { view, search, click, move, reply, details } = await library([
    main,
    other,
    branch('d2d4'),
    branch('e2e4', 'c7c5'),
  ]);
  try {
    search('e4 e5');
    click('Play as Black');
    move('e7e5');
    reply();
    click('Analyze');
    await details();

    click('Unfinished');
    expect(view.getByText('4 of 4 saved lines')).toBeTruthy();
    click('Black');
    expect(view.getByText('2 of 4 saved lines')).toBeTruthy();
    search('e4 e5');
    expect(view.getByText('1 of 4 saved lines')).toBeTruthy();
    expect(view.queryByText('Play as White')).toBeNull();
    click('Play as Black');
    move('e7e5');
    reply();
    expect(view.getByText('All variations complete!')).toBeTruthy();
  } finally {
    view.unmount();
  }
});

test('filtered reviews update when due and keep the hidden schedule and notes intact', async () => {
  const { view, search, click, move, reply, kv, details } = await library([
    { ...main, notes: { 3: note('Develop') } },
    other,
  ]);
  try {
    view.getByTestId('study-lines-close').click();
    flush();
    await view.openTools('Train');
    click('Play as White');
    move('e2e4');
    reply();
    move('g1f3');
    click('Next variation');
    move('e2e4');
    reply();
    move('f1c4');
    click('Analyze');
    await details();

    search('open');
    click('Due for review');
    expect(view.getByText('0 of 2 saved lines')).toBeTruthy();
    view.clock.advance(86_400_000);
    flush();
    expect(view.getByText('1 of 2 saved lines')).toBeTruthy();
    click('Play as White');
    expect(view.getByText('0 of 1 variations mastered')).toBeTruthy();
    move('e2e4');
    reply();
    move('g1f3');
    expect(view.getByText('All variations complete!')).toBeTruthy();
  } finally {
    view.unmount();
  }
  const saved = await session(kv);
  try {
    const [first, second] = saved.book.entries();
    expect(first?.schedule?.white?.days).toBe(3);
    expect(first?.notes).toEqual({ 3: note('Develop') });
    expect(second?.schedule?.white?.days).toBe(1);
  } finally {
    saved.close();
  }
});

test('all pages of matches enter the run while PGN export keeps the whole study', async () => {
  const entries = [
    main,
    other,
    branch('e2e4', 'c7c5'),
    branch('e2e4', 'e7e6'),
    branch('e2e4', 'c7c6'),
    branch('d2d4', 'd7d5'),
  ];
  const { view, search, click, move } = await library(entries);
  try {
    search('e4');
    expect(view.getByText('5 of 6 saved lines')).toBeTruthy();
    expect(view.getByText('Show more')).toBeTruthy();
    expect(view.queryByText('e4 c6')).toBeNull();
    view.getByTestId('study-lines-close').click();
    flush();
    await view.openTools('Import/export');
    click('Import or export PGN');
    click('Export entire study');
    expect(view.getByRole('textbox', { name: 'Study PGN' })).toHaveValue(
      exportStudy(entries)
    );
    view.closeTools();
    view.getByTestId('study-lines').click();
    flush();
    expect(view.getByRole('searchbox')).toHaveValue('e4');
    click('Play as Black');
    expect(view.getByText('0 of 5 variations mastered')).toBeTruthy();
    move('c7c6');
    expect(view.getByText('1 of 5 variations mastered')).toBeTruthy();
  } finally {
    view.unmount();
  }
});
