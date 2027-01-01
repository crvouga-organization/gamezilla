import { expect, test } from 'bun:test';
import { play, START } from '@product/chess-study-client/study-lines';
import {
  canonicalPosition,
  importPgn,
} from '@product/chess-study-client/study-pgn';
import { fireEvent } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { chessSavedKv } from '../src/chess-saved-preferences.example';
import { branch } from './study-fixture';
import { session, studyView } from './study-view';

const game = '1. Nf3 d5 2. g3 d4 3. e4 dxe3 4. dxe3 *';
const saved = [branch('g1f3', 'd7d5', 'g2g3', 'd5d4', 'e2e4', 'd4e3', 'd2e3')];
const enPassant =
  'rnbqkbnr/ppp1pppp/8/8/3pP3/5NP1/PPPP1P1P/RNBQKB1R b KQkq e3 0 3';

async function workspace(
  write?: (text: string) => Promise<void>,
  source = game
) {
  const kv = chessSavedKv({});
  const view = studyView(kv, write, { width: 320, height: 568 });
  const click = (name: string) => {
    view.getByRole('button', { name }).click();
    flush();
  };
  const lines = async () => {
    await view.openTools('Import/export');
  };
  const field = () => view.getByRole('textbox', { name: 'Position FEN' });
  const paste = (value: string) => {
    fireEvent.input(field(), { target: { value } });
    flush();
  };
  await lines();
  click('Import or export PGN');
  fireEvent.input(view.getByRole('textbox', { name: 'Study PGN' }), {
    target: { value: source },
  });
  flush();
  click('Import and analyze');
  await lines();
  click('Share or import FEN');
  return { view, kv, click, lines, field, paste };
}

test('FEN sharing retains only the castling rights still available after each move', async () => {
  const start = 'r3k2r/8/8/8/8/8/8/R3K2R w Kq - 4 17';
  const source = `[SetUp "1"]\n[FEN "${start}"]\n\n17. O-O O-O-O *`;
  const { view, click, field, lines, paste } = await workspace(
    undefined,
    source
  );
  try {
    view.tab('Analysis');
    click('Start');
    view.tab('Import/export');
    expect(field()).toHaveValue(start);
    expect(play(start, 'e1c1')).toBeNull();
    view.tab('Analysis');
    click('17. O-O');
    view.tab('Import/export');
    const afterWhite = 'r3k2r/8/8/8/8/8/8/R4RK1 b q - 5 17';
    expect(field()).toHaveValue(afterWhite);
    view.tab('Analysis');
    click('17... O-O-O');
    view.tab('Import/export');
    expect(field()).toHaveValue('2kr3r/8/8/8/8/8/8/R4RK1 w - - 6 18');
    paste(afterWhite);
    click('Analyze FEN');
    await lines();
    click('Share or import FEN');
    expect(field()).toHaveValue(afterWhite);
  } finally {
    view.unmount();
  }
});

test('the last double pawn push may give check but cannot leave a pre-existing check unanswered', () => {
  const checking = 'k7/8/8/3pP3/4K3/8/8/8 w - d6 0 12';
  expect(canonicalPosition(checking)).toBe(checking);
  expect(play(checking, 'e5d6')?.san).toBe('exd6');
  const pinned = 'k3r3/8/8/3pP3/8/8/8/4K3 w - d6 0 12';
  expect(canonicalPosition(pinned)).toBe(pinned);
  expect(play(pinned, 'e5d6')).toBeNull();
  const illegal = 'k3r3/8/8/3p4/8/8/8/4K3 w - d6 0 12';
  expect(canonicalPosition(illegal)).toBeNull();
  expect(importPgn(`[FEN "${illegal}"]\n\n12. Kd1 *`)).toBeNull();
  expect(canonicalPosition('4k3/8/8/8/3P4/8/8/K3R3 b - d3 0 12')).toBeNull();
});

test('a second bishop on the same square color requires a missing pawn of its own color', () => {
  for (const fen of [
    '4k3/8/8/8/8/PPPPPPPP/8/2B1K1B1 w - - 0 16',
    '2b1k1b1/8/pppppppp/8/8/8/8/4K3 b - - 0 16',
  ]) {
    expect(canonicalPosition(fen)).toBeNull();
    const promoted = fen.replace(/[pP]/, '1');
    expect(canonicalPosition(promoted)).toBe(promoted);
  }
});

test('copy the selected move and open it as a new root with Black to move and en passant available', async () => {
  const writes: string[] = [];
  const { view, kv, click, lines, field, paste } = await workspace(
    async (fen) => {
      writes.push(fen);
    }
  );
  try {
    view.tab('Analysis');
    click('3. e4');
    view.tab('Import/export');
    expect(field()).toHaveValue(enPassant);
    click('Copy FEN');
    await view.findByText('FEN copied.');
    expect(writes).toEqual([enPassant]);
    view.tab('Analysis');
    click('Start');
    view.tab('Import/export');
    expect(field()).toHaveValue(START);
    expect(view.queryByText('FEN copied.')).toBeNull();
    paste(writes[0] ?? '');
    click('Analyze FEN');
    await view.findByText('Black to move');
    await lines();
    expect(view.queryByText('3. e4')).toBeNull();
    click('Share or import FEN');
    expect(field()).toHaveValue(enPassant);
    expect(play(enPassant, 'd4e3')?.san).toBe('dxe3');
  } finally {
    view.unmount();
  }
  const restored = await session(kv);
  expect(restored.book.entries()).toEqual(saved);
  restored.close();
});

test('a rejected FEN keeps the paste, selected move, saved game and PGN draft intact', async () => {
  const { view, kv, click, field, paste } = await workspace();
  try {
    view.tab('Analysis');
    click('3. e4');
    view.tab('Import/export');
    click('Import or export PGN');
    const pgn = view.getByRole('textbox', { name: 'Study PGN' });
    fireEvent.input(pgn, { target: { value: '1. e4 {draft}' } });
    flush();
    const invalid = enPassant.replace('e3', 'a3');
    paste(invalid);
    click('Analyze FEN');
    expect(view.getByText(/Invalid FEN/)).toBeVisible();
    expect(field()).toHaveValue(invalid);
    expect(pgn).toHaveValue('1. e4 {draft}');
    click('Restore current FEN');
    expect(view.queryByText(/Invalid FEN/)).toBeNull();
    expect(field()).toHaveValue(enPassant);
  } finally {
    view.unmount();
  }
  const restored = await session(kv);
  expect(restored.book.entries()).toEqual(saved);
  restored.close();
});

test('a late clipboard result cannot confirm a different board position', async () => {
  const pending = Promise.withResolvers<void>();
  const writes: string[] = [];
  const { view, click, field } = await workspace(async (fen) => {
    writes.push(fen);
    if (writes.length === 1) return pending.promise;
    throw new Error('Clipboard blocked');
  });
  try {
    view.tab('Analysis');
    click('3. e4');
    view.tab('Import/export');
    click('Copy FEN');
    view.tab('Analysis');
    click('Start');
    view.tab('Import/export');
    pending.resolve();
    await pending.promise;
    await Promise.resolve();
    flush();
    expect(view.queryByText('FEN copied.')).toBeNull();
    click('Copy FEN');
    await view.findByText(/Couldn’t copy FEN/);
    expect(field()).toHaveValue(START);
    expect(writes).toEqual([enPassant, START]);
  } finally {
    view.unmount();
  }
});

test('position imports reject malformed fields and inconsistent chess positions', () => {
  for (const fen of [
    '1.e4 *',
    START.replace(' w ', ' x '),
    START.replace('KQkq', 'KK'),
    START.replace('RNBQKBNR', 'RNBQKBN1'),
    START.replace('8', 'p7'),
    START.replace('8', 'Q7'),
    START.replace(/1$/, '0'),
    START.replace(/1$/, '9007199254740992'),
    enPassant.replace('e3', 'b6'),
    enPassant.replace('e3 0', 'e3 2'),
    '8/8/8/8/8/8/8/8 w - - 0 1',
    '8/8/8/8/8/8/4k3/4K3 w - - 0 1',
    '4k3/8/8/8/8/8/4R3/4K3 w - - 0 1',
  ])
    expect(canonicalPosition(fen)).toBeNull();
  expect(canonicalPosition('4k3/8/8/8/8/8/4R3/4K3 b - - 13 27')).toBe(
    '4k3/8/8/8/8/8/4R3/4K3 b - - 13 27'
  );
});
