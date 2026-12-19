import { expect, test } from 'bun:test';
import { fireEvent } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { chessSavedKv } from '../src/chess-saved-preferences.example';
import { importPgn } from '../src/study-pgn';
import { session, studyView } from './study-view';

const source = '1. e4! {Centre} e5 (1... c5 2. d4) 2. Nf3 (2. Bc4) *';

async function rehearsal(side: 'White' | 'Black', pgn = source) {
  const kv = chessSavedKv({});
  const view = studyView(kv);
  const click = (text: string) => {
    view.getByText(text).click();
    flush();
  };
  const details = async () => {
    (await view.findByTestId('study-lines')).click();
    flush();
  };
  const move = (uci: string) => {
    const board = view.getByTestId('chess-study-board');
    board.getBoundingClientRect = () => new DOMRect(0, 0, 320, 320);
    board.dispatchEvent(new Event('ui-testing:element-layout'));
    flush();
    for (const square of [uci.slice(0, 2), uci.slice(2)]) {
      const target = view.getByRole('button', {
        name: new RegExp('^' + square + ','),
      });
      fireEvent.click(target, { detail: 0 });
      flush();
    }
  };
  const reply = () => {
    expect(view.getByText('Opponent replying…')).toBeTruthy();
    view.clock.advance(480);
    flush();
  };
  await details();
  click('Import or export PGN');
  fireEvent.input(view.getByRole('textbox', { name: 'Study PGN' }), {
    target: { value: pgn },
  });
  flush();
  click('Import and analyze');
  await details();
  click('Play as ' + side);
  return { kv, view, click, details, move, reply };
}

test('rehearse every variation, count clean lines only and preserve the annotated study', async () => {
  const { kv, view, click, move, reply, details } = await rehearsal('White');
  try {
    expect(view.getByText('0 of 3 variations mastered')).toBeTruthy();
    expect(view.queryByText(/Nf3/)).toBeNull();
    move('e2e4');
    reply();
    move('f1c4');
    expect(view.getByText('1 of 3 variations mastered')).toBeTruthy();
    click('Next variation');
    move('e2e4');
    reply();
    move('f1c4');
    expect(view.getByText(/No remaining line follows Bc4/)).toBeTruthy();
    click('Hint');
    expect(view.getByText('Look for Nf3.')).toBeTruthy();
    move('g1f3');
    expect(view.getByText('1 of 3 variations mastered')).toBeTruthy();
    click('Retry line');
    move('e2e4');
    reply();
    move('g1f3');
    expect(view.getByText('2 of 3 variations mastered')).toBeTruthy();
    click('Next variation');
    move('e2e4');
    reply();
    move('d2d4');
    expect(view.getByText('All variations complete!')).toBeTruthy();
    expect(view.queryByText('Next tactic')).toBeNull();
    click('Analyze');
    await details();
    click('1. e4! · Note');
    expect(view.getByRole('textbox', { name: 'Comment on 1. e4' })).toHaveValue(
      'Centre'
    );
  } finally {
    view.unmount();
  }
  const restored = await session(kv);
  expect(restored.book.entries()).toEqual(importPgn(source) ?? []);
  restored.close();
});

test('practice replies from the original starting position and return to the selected branch', async () => {
  const { view, click, move, reply, details } = await rehearsal('Black');
  try {
    expect(view.getByText('Black to move')).toBeTruthy();
    move('c7c5');
    reply();
    expect(view.getByText('1 of 3 variations mastered')).toBeTruthy();
    click('Next variation');
    click('Hint');
    expect(view.getByText('Look for e5.')).toBeTruthy();
    move('e7e5');
    reply();
    click('Retry line');
    expect(view.getByText('Black to move')).toBeTruthy();
    move('e7e5');
    reply();
    click('Analyze');
    await details();
    expect(view.getByText('1. e4! · Note')).toBeTruthy();
    expect(view.getByText('2. Nf3')).toBeTruthy();
  } finally {
    view.unmount();
  }
});

test('rehearse every saved move exactly even if an alternative gives checkmate', async () => {
  const fen = 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq g3 0 2';
  const { view, move } = await rehearsal(
    'Black',
    `[SetUp "1"]\n[FEN "${fen}"]\n\n2... Nc6 *`
  );
  try {
    expect(view.getByText('Black to move')).toBeTruthy();
    move('d8h4');
    expect(view.getByText(/No remaining line follows Qh4#/)).toBeTruthy();
    move('b8c6');
    expect(view.getByText('Retry line')).toBeTruthy();
  } finally {
    view.unmount();
  }
});

test('board navigation cannot undo a clean finish between variations or at the end', async () => {
  const { view, click, move } = await rehearsal('White', '1. e4 (1. d4) *');
  try {
    for (const [uci, count] of [
      ['e2e4', 1],
      ['d2d4', 2],
    ] as const) {
      move(uci);
      const board = view.getByTestId('chess-study-board');
      const tap = { pointerId: 1, clientX: 20, clientY: 20 };
      fireEvent.pointerDown(board, { ...tap, buttons: 1 });
      fireEvent.pointerUp(board, tap);
      flush();
      for (const key of ['PageUp', 'Home']) {
        fireEvent.keyDown(board, { key });
        flush();
      }
      expect(view.getByText(count + ' of 2 variations mastered')).toBeTruthy();
      expect(
        view.queryByRole('button', { name: /Previous move|Next move/ })
      ).toBeNull();
      expect(board).not.toHaveAccessibleDescription(/Page Up/);
      if (count === 1) click('Next variation');
    }
    expect(view.getByText('All variations complete!')).toBeTruthy();
  } finally {
    view.unmount();
  }
});

test('a legal king move from an already drawn position cannot start a rehearsal', async () => {
  const { view } = await rehearsal(
    'White',
    '[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/8/4K3 w - - 0 1"]\n\n1. Kd2 *'
  );
  try {
    expect(
      view.getByText('No playable variations for this side.')
    ).toBeTruthy();
    expect(view.queryByText(/variations mastered/)).toBeNull();
  } finally {
    view.unmount();
  }
});

test('count lines ending in a draw but exclude continuations after it', async () => {
  const { view, move } = await rehearsal(
    'White',
    '[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/R7/4K3 w - - 99 51"]\n\n51. Ra3 (51. Ra4 Kd7) *'
  );
  try {
    expect(view.getByText('0 of 1 variations mastered')).toBeTruthy();
    move('a2a3');
    expect(view.getByText('All variations complete!')).toBeTruthy();
  } finally {
    view.unmount();
  }
});
