import { expect, test } from 'bun:test';
import { LIMIT } from '@product/chess-study-client/study-book';
import { START } from '@product/chess-study-client/study-lines';
import { fireEvent } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { chessSavedKv } from '../src/chess-saved-preferences.example';
import { branch, note } from './study-fixture';
import { controls, session, studyView } from './study-view';

const phone = { width: 320, height: 454 };
const review = {
  position: START,
  actions: ['e2e4', 'c7c5'],
  explanation: 'Watch the reply',
  title: 'Review a game',
};

test('My lines opens at the library and explains how moves are saved on a new board', async () => {
  const { view, details, move } = controls();
  try {
    await details();
    expect(view.getByText('No saved lines yet')).toBeVisible();
    expect(view.getByText(/Make a move on the analysis board/)).toBeVisible();
    expect(view.queryByRole('searchbox')).toBeNull();
    view.getByTestId('study-lines-close').click();
    flush();
    move('e2e4');
    await details();
    expect(
      view.getByRole('searchbox', { name: 'Search saved lines' })
    ).toBeVisible();
    expect(view.getByRole('radio', { name: 'Due for review' })).toBeVisible();
    expect(view.getByRole('button', { name: 'Resume e4' })).toBeVisible();
    expect(view.queryByText('Save current line')).toBeNull();
    expect(view.queryByText('Show engine')).toBeNull();
    expect(view.queryByText('Import or export PGN')).toBeNull();
    expect(view.queryByText('Practice set')).toBeNull();
    expect(view.queryByText('Three-minute rush')).toBeNull();
  } finally {
    view.unmount();
  }
});

test('keyboard navigation keeps the selected move and an unsubmitted import while changing tools', async () => {
  const kv = chessSavedKv({});
  const seed = await session(kv);
  seed.book.save(branch('e2e4', 'c7c5'));
  flush();
  seed.close();
  const view = studyView(kv, undefined, phone);
  try {
    await view.openTools('Analysis');
    view.getByRole('button', { name: '1. e4' }).click();
    flush();
    const tab = (name: string) => view.getByRole('tab', { name });
    tab('Analysis').focus();
    fireEvent.keyDown(tab('Analysis'), { key: 'ArrowRight' });
    flush();
    expect(tab('Import/export')).toHaveFocus();
    expect(tab('Import/export')).toHaveAttribute('aria-selected', 'true');
    expect(view.queryByRole('button', { name: 'Show engine' })).toBeNull();
    view.getByRole('button', { name: 'Import or export PGN' }).click();
    flush();
    const field = () => view.getByRole('textbox', { name: 'Study PGN' });
    fireEvent.input(field(), { target: { value: '1. d4 {draft}' } });
    flush();
    view.tab('Train');
    expect(view.getByRole('button', { name: 'Play as Black' })).toBeVisible();
    expect(view.queryByRole('textbox', { name: 'Study PGN' })).toBeNull();
    view.tab('Import/export');
    expect(field()).toHaveValue('1. d4 {draft}');
    view.tab('Analysis');
    expect(view.getByRole('button', { name: '1. e4' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    view.closeTools();
    expect(view.getByText('Black to move')).toBeVisible();
  } finally {
    view.unmount();
  }
});

test('a replay can be kept explicitly, and returning to its prefix never creates a duplicate', async () => {
  const kv = chessSavedKv({});
  const view = studyView(kv, undefined, phone, { review });
  try {
    const lines = await view.findByTestId('study-lines');
    lines.click();
    flush();
    view.getByRole('button', { name: 'Save current line' }).click();
    flush();
    expect(view.getByRole('button', { name: 'Resume e4 c5' })).toBeVisible();
    expect(view.queryByText('Save current line')).toBeNull();
    view.getByTestId('study-lines-close').click();
    flush();
    view.getByRole('button', { name: 'Previous move' }).click();
    flush();
    lines.click();
    flush();
    expect(view.queryByText('Save current line')).toBeNull();
    expect(view.getByRole('button', { name: 'Resume e4 c5' })).toBeVisible();
  } finally {
    view.unmount();
  }
  const restored = await session(kv);
  try {
    expect(restored.book.entries()).toEqual([branch('e2e4', 'c7c5')]);
  } finally {
    restored.close();
  }
});

test('saving a replay at capacity cannot evict an older line or its notes', async () => {
  const kv = chessSavedKv({});
  const files = [...'abcdefgh'];
  const entries = files
    .flatMap((white) =>
      files.map((black) => ({
        ...branch(white + '2' + white + '3', black + '7' + black + '6'),
        notes: { 1: note('Quiet move') },
      }))
    )
    .slice(0, LIMIT);
  const seed = await session(kv);
  expect(seed.book.importStudy(entries)).toBeUndefined();
  flush();
  seed.close();
  const view = studyView(kv, undefined, phone, { review });
  try {
    (await view.findByTestId('study-lines')).click();
    flush();
    view.getByRole('button', { name: 'Save current line' }).click();
    flush();
    expect(view.getByText(/Nothing was replaced/)).toBeVisible();
    expect(
      view.getByRole('button', { name: 'Save current line' })
    ).toBeEnabled();
  } finally {
    view.unmount();
  }
  const restored = await session(kv);
  try {
    expect(restored.book.entries()).toEqual(entries);
  } finally {
    restored.close();
  }
});
