import { afterEach, expect, test } from 'bun:test';
import { fireEvent, screen, within } from '@solidjs/testing-library';
import { type MountedBoard, mountBoard } from './board-fixture';

const slot: { board: MountedBoard | undefined } = { board: undefined };
afterEach(() => {
  slot.board?.unmount();
  slot.board = undefined;
});

function start(props: Parameters<typeof mountBoard>[0] = {}) {
  slot.board = mountBoard({ showGuidance: true, matchInput: true, ...props });
  const field = screen.getByRole('textbox', { name: 'Chess move or command' });
  field.focus();
  return (text: string) => {
    fireEvent.input(field, { target: { value: text } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(document.activeElement).toBe(field);
    return screen.getByRole('status').textContent;
  };
}

test('a board without move entry retains its keyboard shortcut target', () => {
  slot.board = mountBoard();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.getByRole('application').tabIndex).toBe(0);
});

test('a keyboard game ends in mate with one announcement for each move', () => {
  const enter = start();
  expect(screen.getByRole('application').tabIndex).toBe(-1);
  const grid = within(
    screen.getByRole('grid', { name: 'Chess board squares' })
  );
  expect(grid.getAllByRole('row')).toHaveLength(8);
  expect(grid.getAllByRole('gridcell')).toHaveLength(64);
  expect(grid.getByRole('button', { name: 'e4, empty' })).toBeTruthy();
  expect(enter('last')).toBe('No moves yet.');
  expect(enter('clocks')).toBe('Untimed game.');
  expect(enter('e5')).toContain('Illegal move');
  expect(enter('f3')).toBe('White pawn f2 to f3.');
  expect(enter('e5')).toBe('Black pawn e7 to e5.');
  expect(enter('last')).toBe('Black pawn e7 to e5.');
  expect(enter('file e')).toContain('e5, Black pawn');
  expect(enter('rank 3')).toContain('f3, White pawn');
  expect(enter('board')).toContain('White to move.');
  expect(enter('g4')).toBe('White pawn g2 to g4.');
  expect(enter('Qh4#')).toBe('Black queen d8 to h4. Checkmate. Black wins.');
  expect(grid.getByRole('button', { name: 'h4, Black queen' })).toBeTruthy();
  expect(slot.board?.moves).toEqual(['f2f3', 'e7e5', 'g2g4', 'd8h4']);
});

test('two legal knights need a source and an illegal move cannot advance play', () => {
  const enter = start({ fen: '4k3/8/8/8/8/8/8/1N2KN2 w - - 0 1' });
  expect(enter('Nd2')).toContain('Ambiguous');
  expect(enter('Na8')).toContain('Illegal');
  expect(slot.board?.moves).toEqual([]);
  expect(enter('Nbd2')).toBe('White knight b1 to d2.');
  expect(slot.board?.moves).toEqual(['b1d2']);
});

test('the opponent turn allows questions but cannot send a move', () => {
  const enter = start({ matchInput: false });
  expect(enter('e4')).toBe('You cannot move now.');
  expect(enter('rank 5')).toBe('Empty line.');
  expect(slot.board?.moves).toEqual([]);
});

test('typed promotion overrides auto queen', () => {
  const enter = start({
    fen: '7k/P7/8/8/8/8/8/7K w - - 0 1',
    autoPromoteQueen: true,
  });
  expect(enter('a8=R+')).toBe('White pawn a7 to a8. Promotes to rook. Check.');
  expect(enter('rank 8')).toContain('a8, White rook');
});

test('castling and captures name the action', () => {
  const enter = start();
  enter('e4');
  enter('e5');
  enter('Nf3');
  enter('Nc6');
  expect(enter('Nxe5')).toBe('White knight f3 takes pawn on e5.');
  enter('Nxe5');
  enter('Be2');
  enter('Nf6');
  expect(enter('O-O')).toBe('White castles kingside.');
});

test('a second move cannot slip through while the parent still shows the previous turn', () => {
  const enter = start({ fen: '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1' });
  expect(enter('e4')).toBe('White pawn e2 to e4.');
  expect(enter('Ke7')).toBe('You cannot move now.');
  expect(slot.board?.moves).toEqual(['e2e4']);
});

const CHESS960 =
  'bbqnnrkr/pppppppp/8/8/8/8/PPPPPPPP/BBQNNRKR w HFhf - 0 1 960:0';
test('a Chess960 game is played by typing', () => {
  const enter = start({ fen: CHESS960 });
  expect(enter('e5')).toContain('Illegal move');
  expect(enter('e4')).toBe('White pawn e2 to e4.');
  expect(slot.board?.moves).toEqual(['e2e4']);
});

test('the opponent turn cannot be skipped in Chess960', () => {
  const enter = start({ fen: CHESS960 });
  expect(enter('Nd3')).toBe('White knight e1 to d3.');
  expect(enter('e5')).toBe('You cannot move now.');
  expect(slot.board?.moves).toEqual(['e1d3']);
});

test.each([
  ['O-O-O', 'nnrkbbqr/pppppppp/8/8/8/8/PPPPPPPP/NNRKBBQR w HChc - 0 1 960:74'],
  ['0-0-0', 'nnrkbbqr/pppppppp/8/8/8/8/PPPPPPPP/NNRKBBQR w HChc - 0 1 960:74'],
  ['d1c1', 'nnrkbbqr/pppppppp/8/8/8/8/PPPPPPPP/NNRKBBQR w HChc - 0 1 960:74'],
])('%s castles from a shuffled Chess960 start', (typed, fen) => {
  const enter = start({ fen });
  expect(enter('O-O')).toContain('Illegal move');
  expect(enter(typed)).toBe('White castles queenside.');
  expect(enter('rank 1')).toContain('c1, White king. d1, White rook');
  expect(slot.board?.moves).toHaveLength(1);
});
