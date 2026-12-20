import { SQUARES, type Square } from 'chess.js';
import { figureBackground } from './chess-board-pieces/figures';
import { LocalGame } from './local-game';

const names = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};
const game = new LocalGame();

function element(id: string): HTMLElement {
  const node = document.getElementById(id);
  if (!node) throw new Error('Missing local chess control ' + id);
  return node;
}

const board = element('board');
const promotion = element('promote');
const cells = SQUARES.map((square, index) => ({
  square,
  button: makeCell(square, index),
}));

function moveFocus(event: KeyboardEvent, index: number): void {
  const deltas: Record<string, number> = {
    ArrowDown: 8,
    ArrowUp: -8,
    ArrowLeft: -1,
    ArrowRight: 1,
  };
  const delta = deltas[event.key];
  if (delta === undefined) return;
  event.preventDefault();
  const target = index + delta;
  if (Math.abs(delta) === 1 && Math.floor(index / 8) !== Math.floor(target / 8))
    return;
  cells[target]?.button.focus();
}

function makeCell(square: Square, index: number): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.tabIndex = square === 'e2' ? 0 : -1;
  button.className = (index + Math.floor(index / 8)) % 2 ? 'dark' : 'light';
  button.addEventListener('focus', () => {
    for (const cell of cells)
      cell.button.tabIndex = cell.button === button ? 0 : -1;
  });
  button.addEventListener('keydown', (event) => moveFocus(event, index));
  button.addEventListener('click', () => {
    game.choose(square);
    paint();
    if (game.promotion) promotion.querySelector('button')?.focus();
  });
  return button;
}

function drawSquare(square: Square, button: HTMLButtonElement): void {
  const piece = game.chess.get(square);
  const selected = game.selected === square;
  const legal = game.options.some((move) => move.to === square);
  const label = piece
    ? (piece.color === 'w' ? 'white ' : 'black ') + names[piece.type]
    : 'empty';
  button.setAttribute(
    'aria-label',
    square + ' ' + label + (legal ? ', legal destination' : '')
  );
  button.setAttribute('aria-pressed', String(selected));
  button.classList.toggle('legal', legal);
  button.classList.toggle('capture', legal && !!piece);
  button.style.backgroundImage = piece
    ? figureBackground(`${piece.color}${piece.type}`)
    : 'none';
}

function paint(): void {
  const history = game.chess.history({ verbose: true });
  const last = history.at(-1);
  for (const { square, button } of cells) {
    drawSquare(square, button);
    button.classList.toggle(
      'recent',
      last?.from === square || last?.to === square
    );
  }
  element('turn').textContent = game.status();
  element('moves').textContent =
    history
      .slice(-4)
      .map((move) => move.san)
      .join('  ·  ') || 'Choose a piece, then a highlighted square.';
  element('undo').toggleAttribute('disabled', !last);
  promotion.hidden = !game.promotion;
  board.inert = !!game.promotion;
}

function restart(computer: boolean): void {
  game.reset(computer);
  element('computer').setAttribute('aria-pressed', String(computer));
  element('together').setAttribute('aria-pressed', String(!computer));
  element('restart').hidden = true;
  paint();
  cells[SQUARES.indexOf('e2')]?.button.focus();
}

function requestGame(computer: boolean): void {
  if (!game.chess.history().length || game.chess.isGameOver()) {
    restart(computer);
    return;
  }
  const confirm = element('confirm');
  confirm.textContent = computer
    ? 'Start against computer'
    : 'Start two-player game';
  confirm.onclick = () => restart(computer);
  board.inert = true;
  promotion.hidden = true;
  element('undo').toggleAttribute('disabled', true);
  element('restart').hidden = false;
  element('cancel').focus();
}

for (const { button } of cells) board.appendChild(button);
for (const button of promotion.querySelectorAll('button')) {
  button.addEventListener('click', () => {
    const target = game.promotion;
    if (button.value) game.promote(button.value);
    else game.clear();
    paint();
    if (target) cells[SQUARES.indexOf(target)]?.button.focus();
  });
}
element('undo').addEventListener('click', () => {
  const restored = game.undo();
  paint();
  if (restored) cells[SQUARES.indexOf(restored)]?.button.focus();
});
element('computer').addEventListener('click', () => requestGame(true));
element('together').addEventListener('click', () => requestGame(false));
element('new').addEventListener('click', () => requestGame(game.computer));
element('cancel').addEventListener('click', () => {
  element('restart').hidden = true;
  paint();
  if (game.promotion) promotion.querySelector('button')?.focus();
  else element('new').focus();
});
paint();
element('loading').hidden = true;
element('game').hidden = false;
