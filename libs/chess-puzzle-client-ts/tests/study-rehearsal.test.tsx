import { expect, test } from 'bun:test';
import { fireEvent } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { chessSavedKv } from '../src/chess-saved-preferences.example';
import { START } from '../src/study-lines';
import { exportStudy, importPgn } from '../src/study-pgn';
import { session, studyView } from './study-view';

const source = '1. e4! {Centre} e5 (1... c5 2. d4) 2. Nf3 (2. Bc4) *';

function controls(kv = chessSavedKv({})) {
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
  return { kv, view, click, details, move, reply };
}

async function rehearsal(side: 'White' | 'Black', pgn = source) {
  const current = controls();
  const { click, view, details } = current;
  await details();
  click('Import or export PGN');
  fireEvent.input(view.getByRole('textbox', { name: 'Study PGN' }), {
    target: { value: pgn },
  });
  flush();
  click('Import and analyze');
  await details();
  click('Play as ' + side);
  return current;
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
  expect(restored.book.entries()).toEqual(
    (importPgn(source) ?? []).map((line) => ({
      ...line,
      training: { white: 'mastered' },
      schedule: { white: { days: 1, due: expect.any(Number) } },
    }))
  );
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

test('a hint on a shared prefix marks only the played branch and review clears it across reloads', async () => {
  const run = await rehearsal('White');
  try {
    run.click('Hint');
    run.move('e2e4');
    run.reply();
    run.move('f1c4');
    expect(run.view.getByText('Retry line')).toBeTruthy();
  } finally {
    run.view.unmount();
  }
  const review = controls(run.kv);
  try {
    await review.details();
    expect(
      review.view.getByText('White · 0 mastered · 1 to review')
    ).toBeTruthy();
    expect(review.view.queryByText('Review as Black')).toBeNull();
    review.click('Review as White');
    expect(review.view.getByText('0 of 1 variations mastered')).toBeTruthy();
    review.move('e2e4');
    review.reply();
    review.move('g1f3');
    expect(review.view.getByText(/No remaining line follows Nf3/)).toBeTruthy();
    review.move('f1c4');
    review.click('Retry line');
    review.move('e2e4');
    review.reply();
    review.move('f1c4');
    expect(review.view.getByText('All variations complete!')).toBeTruthy();
  } finally {
    review.view.unmount();
  }
  const after = controls(run.kv);
  try {
    await after.details();
    expect(
      after.view.getByText('White · 1 mastered · 0 to review')
    ).toBeTruthy();
    expect(after.view.queryByText('Review as White')).toBeNull();
    after.click('Saved lines (3)');
    expect(after.view.getAllByText('Mastered as White')).toHaveLength(1);
  } finally {
    after.view.unmount();
  }
  const restored = await session(run.kv);
  try {
    const entries = restored.book.entries();
    expect(exportStudy(entries)).toBe(exportStudy(importPgn(source) ?? []));
    expect(entries.find((line) => line.training)?.actions.at(-1)).toBe('f1c4');
  } finally {
    restored.close();
  }
});

test('misses persist immediately and the same moves have separate results by side and starting FEN', async () => {
  const custom = START.replace(/1$/, '24');
  const pgn = '1. e4 e5 *\n[SetUp "1"]\n[FEN "' + custom + '"]\n\n24. e4 e5 *';
  const run = await rehearsal('Black', pgn);
  try {
    run.move('c7c5');
    expect(run.view.getByText(/No remaining line follows c5/)).toBeTruthy();
  } finally {
    run.view.unmount();
  }
  const restored = controls(run.kv);
  try {
    await restored.details();
    expect(
      restored.view.getByText('Black · 0 mastered · 1 to review')
    ).toBeTruthy();
    restored.click('Play as White');
    restored.move('e2e4');
    restored.reply();
    restored.click('Analyze');
    await restored.details();
    expect(
      restored.view.getByText('White · 1 mastered · 0 to review')
    ).toBeTruthy();
    restored.click('Review as Black');
    expect(restored.view.getByText('Black to move')).toBeTruthy();
    restored.move('e7e5');
    expect(restored.view.getByText('All variations complete!')).toBeTruthy();
  } finally {
    restored.view.unmount();
  }
  const saved = await session(run.kv);
  try {
    const entries = saved.book.entries();
    expect(entries).toHaveLength(2);
    expect(entries.find((line) => line.position === START)?.training).toEqual({
      white: 'mastered',
      black: 'mastered',
    });
    expect(
      entries.find((line) => line.position === custom)?.training
    ).toBeUndefined();
  } finally {
    saved.close();
  }
});

test('leaving at an ambiguous mistake does not assign a result to either sibling', async () => {
  const run = await rehearsal('White', '1. e4 (1. d4) *');
  try {
    run.move('g1f3');
    expect(run.view.getByText(/No remaining line follows Nf3/)).toBeTruthy();
  } finally {
    run.view.unmount();
  }
  const saved = await session(run.kv);
  try {
    expect(saved.book.entries()).toEqual(importPgn('1. e4 (1. d4) *') ?? []);
  } finally {
    saved.close();
  }
});

test('extending a mastered line retains its name and notes but requires practicing the new moves', async () => {
  const run = await rehearsal('White', '1. e4! {Centre} *');
  try {
    run.move('e2e4');
    expect(run.view.getByText('All variations complete!')).toBeTruthy();
  } finally {
    run.view.unmount();
  }
  const saved = await session(run.kv);
  try {
    const line = saved.book.entries()[0];
    if (!line) throw new Error('missing saved line');
    expect(line.training?.white).toBe('mastered');
    saved.book.rename(line, 'My opening');
    flush();
    expect(saved.book.importLines(importPgn('1. e4 e5 2. Nf3 *') ?? [])).toBe(
      true
    );
    flush();
    expect(saved.book.entries()[0]?.training).toBeUndefined();
    expect(saved.book.entries()).toEqual([
      {
        result: 'branch',
        position: START,
        notes: { 1: { comment: 'Centre', nags: [1] } },
        actions: ['e2e4', 'e7e5', 'g1f3'],
        lineName: 'My opening',
      },
    ]);
  } finally {
    saved.close();
  }
});

const day = 86_400_000;

test('only a completed line returns when due, including after reload and early practice', async () => {
  const run = await rehearsal('White', '1. e4 (1. d4) *');
  try {
    run.move('e2e4');
    expect(run.view.getByText(/^Next review ·/)).toBeTruthy();
    run.click('Analyze');
    await run.details();
    run.view.clock.advance(day / 2);
    run.click('Play as White');
    run.move('e2e4');
  } finally {
    run.view.unmount();
  }
  const repeat = controls(run.kv);
  try {
    await repeat.details();
    repeat.view.clock.advance(day - 1);
    flush();
    expect(repeat.view.queryByText('Review as White')).toBeNull();
    expect(repeat.view.getByText(/^Next review ·/)).toBeTruthy();
    repeat.view.clock.advance(1);
    flush();
    expect(
      repeat.view.getByText('White · 1 mastered · 1 to review')
    ).toBeTruthy();
    repeat.click('Review as White');
    expect(repeat.view.getByText('0 of 1 variations mastered')).toBeTruthy();
    repeat.move('e2e4');
    expect(repeat.view.getByText('All variations complete!')).toBeTruthy();
    repeat.click('Analyze');
    await repeat.details();
    repeat.view.clock.advance(3 * day - 1);
    flush();
    expect(repeat.view.queryByText('Review as White')).toBeNull();
    repeat.view.clock.advance(1);
    flush();
    repeat.click('Review as White');
    repeat.click('Hint');
    repeat.move('e2e4');
    expect(repeat.view.queryByText(/^Next review ·/)).toBeNull();
    repeat.click('Retry line');
    repeat.move('e2e4');
  } finally {
    repeat.view.unmount();
  }
  const restored = await session(run.kv);
  try {
    const lines = restored.book.entries();
    expect(lines.find((line) => line.actions[0] === 'e2e4')?.schedule).toEqual({
      white: { days: 1, due: 5 * day },
    });
    expect(
      lines.find((line) => line.actions[0] === 'd2d4')?.schedule
    ).toBeUndefined();
  } finally {
    restored.close();
  }
});

test('practice a single saved variation and its replies on separate review schedules without duplicating it', async () => {
  const { kv, view, move, reply, click } = controls();
  try {
    await view.findByTestId('study-lines');
    move('e2e4');
    move('e7e5');
    click('Practice line');
    move('e2e4');
    reply();
    expect(view.getByText('All variations complete!')).toBeTruthy();
    click('Analyze');
    click('Practice replies');
    expect(view.getByText('Black to move')).toBeTruthy();
    click('Hint');
    move('e7e5');
    expect(view.getByText('Retry line')).toBeTruthy();
  } finally {
    view.unmount();
  }
  const restored = await session(kv);
  try {
    expect(restored.book.entries()).toEqual([
      {
        position: START,
        actions: ['e2e4', 'e7e5'],
        result: 'branch',
        training: { white: 'mastered', black: 'review' },
        schedule: { white: { days: 1, due: expect.any(Number) } },
      },
    ]);
  } finally {
    restored.close();
  }
});
