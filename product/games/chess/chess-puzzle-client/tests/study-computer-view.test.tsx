import { expect, test } from 'bun:test';
import { fireEvent } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { chessSavedKv } from '../src/chess-saved-preferences.example';
import { branch } from './study-fixture';
import { controls, session } from './study-view';

const rook = 'k7/8/2K5/8/8/8/8/1R6 w - - 1 17';
const check = 'k7/8/2K5/8/8/8/8/R7 b - - 2 17';
const reply = '1k6/8/2K5/8/8/8/8/R7 w - - 3 18';

async function workspace(position?: string) {
  const storage = chessSavedKv({});
  const writes: string[] = [];
  const game = controls({
    ...storage,
    put: (key, value) => {
      writes.push(key);
      return storage.put(key, value);
    },
  });
  const { view, details, click } = game;
  const field = () => view.getByRole('textbox', { name: 'Position FEN' });
  if (position) {
    await details('Import/export');
    click('Share or import FEN');
    fireEvent.input(field(), { target: { value: position } });
    flush();
    click('Analyze FEN');
  }
  await view.findByTestId('study-lines');
  function advance(ms: number) {
    view.clock.advance(ms);
    flush();
  }
  const board = () => view.getByTestId('chess-study-board');
  const square = (name: string) =>
    view.getByRole('button', { name: new RegExp('^' + name) });
  const button = (name: string) => view.getByRole('button', { name });
  return { ...game, field, advance, board, square, button, writes };
}

async function navigateGame(game: Awaited<ReturnType<typeof workspace>>) {
  const { view, details, click, field, board, square } = game;
  await details('Import/export');
  click('Share or import FEN');
  expect(field()).toHaveValue(reply);
  view.tab('Analysis');
  click('17. Ra1+');
  view.tab('Import/export');
  expect(field()).toHaveValue(check);
  view.tab('Analysis');
  click('17... Kb8');
  view.tab('Import/export');
  expect(field()).toHaveValue(reply);
  view.tab('Analysis');
  click('Start');
  view.tab('Import/export');
  expect(field()).toHaveValue(rook);
  view.tab('Analysis');
  click('17... Kb8');
  view.tab('Import/export');
  expect(field()).toHaveValue(reply);
  view.closeTools();
  fireEvent.keyDown(board(), { key: 'Home' });
  flush();
  expect(square('b1, White rook')).toBeVisible();
  fireEvent.keyDown(board(), { key: 'PageDown' });
  flush();
  expect(square('a1, White rook')).toBeVisible();
  expect(square('a8, Black king')).toBeVisible();
  fireEvent.keyDown(board(), { key: 'End' });
  flush();
  expect(square('b8, Black king')).toBeVisible();
}

test('selecting Kit keeps the chosen level and changes the reply to e4', async () => {
  const { view, click, move, advance, square, writes } = await workspace();
  try {
    click('Play from here');
    click('Kit');
    click('Play as White');
    expect(view.getByText(/Kit · Steady/)).toBeVisible();
    move('e2e4');
    advance(340);
    expect(square('c5, Black pawn')).toBeVisible();
    expect(writes).toEqual([]);
  } finally {
    view.unmount();
  }
});

test('play a custom position, undo before and after a computer reply, then analyze the game', async () => {
  const game = await workspace(rook);
  const { view, click, board, square, move, advance, kv } = game;
  try {
    click('Play from here');
    expect(view.getByRole('radio', { name: /^Steady · ~/ })).toHaveAttribute(
      'aria-checked',
      'true'
    );
    expect(view.getByText(/^Summit · ~/)).toBeVisible();
    view.getByTestId('level-first').click();
    flush();
    click('Play as White');
    expect(board()).toHaveAccessibleName('Chess board, white facing you');
    move('b1a1');
    advance(339);
    expect(square('a1, White rook')).toBeVisible();
    expect(square('a8, Black king')).toHaveAttribute('aria-disabled', 'true');
    click('Take back');
    advance(340);
    expect(square('b1, White rook')).toBeVisible();
    expect(square('a8, Black king')).toBeVisible();
    move('b1a1');
    advance(340);
    expect(square('b8, Black king')).toBeVisible();
    click('Take back');
    expect(square('b1, White rook')).toBeVisible();
    expect(square('a8, Black king')).toBeVisible();
    move('b1a1');
    advance(340);
    click('Analyze game');
    await navigateGame(game);
    expect(game.writes).toEqual([]);
  } finally {
    view.unmount();
  }
  const restored = await session(kv);
  try {
    expect(restored.book.entries()).toEqual([]);
  } finally {
    restored.close();
  }
});

test('playing Black from a saved move and leaving during the reply preserves the study cursor and line', async () => {
  const { kv, view, move, click, details, board, square, advance, field } =
    await workspace();
  try {
    move('g1f3');
    move('d7d5');
    await details('Analysis');
    click('1. Nf3');
    view.closeTools();
    click('Play from here');
    view.getByTestId('level-summit').click();
    flush();
    click('Play as Black');
    expect(board()).toHaveAccessibleName('Chess board, black facing you');
    move('e7e5');
    expect(square('e5, Black pawn')).toBeVisible();
    click('Back to study');
    advance(1000);
    await details('Import/export');
    click('Share or import FEN');
    expect(field()).toHaveValue(
      'rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq - 1 1'
    );
    view.tab('Analysis');
    expect(view.getByText('1... d5')).toBeVisible();
  } finally {
    view.unmount();
  }
  const restored = await session(kv);
  try {
    expect(restored.book.entries()).toEqual([branch('g1f3', 'd7d5')]);
  } finally {
    restored.close();
  }
});

test('choosing the side that moves second lets the computer open again after restart', async () => {
  const { view, click, square, button, advance } = await workspace(check);
  try {
    click('Play from here');
    click('Play as White');
    advance(340);
    expect(square('b8, Black king')).toBeVisible();
    expect(button('Take back')).toBeDisabled();
    click('Restart game');
    advance(339);
    expect(square('a8, Black king')).toBeVisible();
    advance(1);
    expect(square('b8, Black king')).toBeVisible();
  } finally {
    view.unmount();
  }
});

test('giving mate stops play until the last decision is taken back', async () => {
  const { view, click, move, advance, square } = await workspace(
    '7k/8/5KQ1/8/8/8/8/8 w - - 0 1'
  );
  try {
    click('Play from here');
    click('Play as White');
    move('g6g7');
    advance(1000);
    expect(view.getByText(/White wins by checkmate/)).toBeVisible();
    expect(view.getByText(/^Try Sharp/)).toBeVisible();
    expect(square('g7, White queen')).toHaveAttribute('aria-disabled', 'true');
    click('Take back');
    expect(square('g6, White queen')).toHaveAttribute('aria-disabled', 'false');
    expect(view.getByText('Your move')).toBeVisible();
    expect(view.queryByText(/^Try Sharp/)).toBeNull();
    move('g6g7');
    view.getByText(/^Try Sharp/).click();
    flush();
    expect(view.getByText(/Ellis · Sharp/)).toBeVisible();
    expect(square('g6, White queen')).toBeVisible();
  } finally {
    view.unmount();
  }
});

for (const [status, position] of [
  ['Draw', '4k3/8/8/8/8/8/8/4K3 w - - 0 1'],
  ['Checkmate', '7k/6Q1/5K2/8/8/8/8/8 b - - 0 1'],
  ['Stalemate', '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'],
] as const) {
  test(`${status} leaves computer practice unavailable`, async () => {
    const { view } = await workspace(position);
    try {
      expect(view.getByText(status)).toBeVisible();
      expect(view.queryByRole('button', { name: 'Play from here' })).toBeNull();
    } finally {
      view.unmount();
    }
  });
}

test('study tools announce disclosure state and accept only Chess960 numbers from 0 through 959', async () => {
  const { view, details, click, button } = await workspace();
  try {
    await details('Import/export');
    for (const [open, close] of [
      ['Share or import FEN', 'Hide FEN'],
      ['Import or export PGN', 'Hide PGN'],
      ['Show engine', 'Hide engine'],
      ['Set up Chess960', 'Hide Chess960 setup'],
    ] as const) {
      if (open === 'Show engine') view.tab('Analysis');
      expect(button(open)).toHaveAttribute('aria-expanded', 'false');
      click(open);
      expect(button(close)).toHaveAttribute('aria-expanded', 'true');
      click(close);
      expect(button(open)).toHaveAttribute('aria-expanded', 'false');
    }
    click('Set up Chess960');
    const field = view.getByRole('textbox', { name: 'Chess960 position' });
    expect(field).toHaveAttribute('inputmode', 'numeric');
    const enter = (value: string) =>
      fireEvent.input(field, { target: { value } });
    enter('0');
    expect(button('Start Chess960')).toBeEnabled();
    enter('960');
    expect(button('Start Chess960')).toBeDisabled();
    expect(field).toHaveAttribute('aria-invalid', 'true');
    enter('959');
    expect(button('Start Chess960')).toBeEnabled();
  } finally {
    view.unmount();
  }
});

test('a checkmated player can inspect blocked and attacked squares without a fictitious engine line', async () => {
  const { view, details, click, button } = await workspace(
    'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3'
  );
  try {
    await details('Analysis');
    expect(view.queryByText('Play both sides from this position')).toBeNull();
    expect(view.queryByRole('button', { name: 'King of the Hill' })).toBeNull();
    expect(view.queryByRole('button', { name: 'Three-Check' })).toBeNull();
    expect(button('Set up Chess960')).toBeVisible();
    click('Show engine');
    expect(view.getByText('Checkmate · Black wins')).toBeVisible();
    expect(view.getByText(/queen on h4 checks the king on e1/)).toBeVisible();
    expect(view.queryByText(/Select a line/)).toBeNull();
    expect(button('Inspect king squares')).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    click('Inspect king squares');
    expect(view.getByText('d1 · Occupied by White’s queen.')).toBeVisible();
    expect(view.getByText('f2 · Covered by the queen on h4.')).toBeVisible();
    click('Hide king squares');
    expect(view.queryByText(/f2 · Covered/)).toBeNull();
  } finally {
    view.unmount();
  }
});

test('the engine explains a stalemate even though no piece is giving check', async () => {
  const { view, details, click } = await workspace(
    '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'
  );
  try {
    await details('Analysis');
    expect(view.queryByText('Play both sides from this position')).toBeNull();
    click('Show engine');
    expect(
      view.getByText(/king on h8 is safe, but Black has no legal move/)
    ).toBeVisible();
    expect(view.queryByText(/Select a line/)).toBeNull();
    click('Inspect king squares');
    expect(view.getByText(/g8 · Covered by the queen on f7/)).toBeVisible();
  } finally {
    view.unmount();
  }
});

test('trying mate then undoing returns to playable engine lines', async () => {
  const { view, details, click } = await workspace(
    '7k/5Q2/6K1/8/8/8/8/8 w - - 0 1'
  );
  try {
    await details('Analysis');
    click('Show engine');
    const finish = view.getAllByRole('button', { name: /White mates in 1/ })[0];
    if (!finish) throw new Error('Expected a mating move');
    fireEvent.click(finish);
    flush();
    expect(view.getByText('Checkmate · White wins')).toBeVisible();
    expect(view.queryByText('Play both sides from this position')).toBeNull();
    click('Inspect king squares');
    click('Undo move');
    expect(view.queryByText(/Checkmate ·/)).toBeNull();
    expect(view.getByText(/Select a line to play/)).toBeVisible();
    expect(
      view.getByRole('button', { name: 'King of the Hill' })
    ).toBeVisible();
    expect(view.getByRole('button', { name: 'Three-Check' })).toBeVisible();
  } finally {
    view.unmount();
  }
});

test('bare kings can still race for the hill, but have no checks to give', async () => {
  const { view, details, click, move } = await workspace(
    '7k/8/8/8/8/4K3/8/8 w - - 99 1'
  );
  try {
    await details('Analysis');
    expect(view.queryByRole('button', { name: 'Three-Check' })).toBeNull();
    click('King of the Hill');
    move('e3e4');
    expect(view.getByText('White wins')).toBeVisible();
    click('Undo move');
    expect(view.queryByText('White wins')).toBeNull();
    move('e3d4');
    expect(view.getByText('White wins')).toBeVisible();
  } finally {
    view.unmount();
  }
});

test('a king already on the hill still has a playable Three-Check game', async () => {
  const { view, details, click, move } = await workspace(
    '7k/8/8/8/4K3/8/R7/8 w - - 0 1'
  );
  try {
    await details('Analysis');
    expect(view.queryByRole('button', { name: 'King of the Hill' })).toBeNull();
    click('Three-Check');
    move('a2a8');
    expect(view.getByText('Checks · White 1/3 · Black 0/3')).toBeVisible();
  } finally {
    view.unmount();
  }
});

test('a Chess960 game carries castling rights and the variant through analysis and PGN import', async () => {
  const { view, details, click, advance, field, writes } = await workspace();
  try {
    await details('Analysis');
    click('Set up Chess960');
    click('Start Chess960');
    await details('Import/export');
    click('Share or import FEN');
    expect(field()).toHaveValue(
      'bqnnrkrb/pppppppp/8/8/8/8/PPPPPPPP/BQNNRKRB w GEge - 0 1'
    );
    click('Analyze FEN');
    click('Play from here');
    click('Play as White');
    click('Castle kingside');
    advance(340);
    click('Analyze game');
    await details('Import/export');
    click('Import or export PGN');
    click('Export current line to PGN field');
    expect(view.getByRole('textbox', { name: 'Study PGN' })).toHaveValue(
      '[Variant "Chess960"]\n[SetUp "1"]\n[FEN "bqnnrkrb/pppppppp/8/8/8/8/PPPPPPPP/BQNNRKRB w GEge - 0 1"]\n[Result "*"]\n\n1. O-O O-O *'
    );
    click('Import and analyze');
    expect(view.getByText('Standard study')).toBeVisible();
    click('Undo move');
    expect(view.getByText('Castle kingside')).toBeVisible();
    expect(writes).toEqual([]);
  } finally {
    view.unmount();
  }
});
