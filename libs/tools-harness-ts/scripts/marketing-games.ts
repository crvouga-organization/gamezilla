import { sokobanWarehousePacks } from '@libs/sokoban-shared-ts/sokoban-catalog';
import { decodeSokobanBoard } from '@libs/sokoban-shared-ts/sokoban-definition';
import {
  applySokobanMove,
  decodeSokobanAction,
  initialSokobanPosition,
  sokobanComplete,
} from '@libs/sokoban-shared-ts/sokoban-position';
import type { Validation } from '@libs/sokoban-shared-ts/sokoban-types';
import { present } from '@pkgs/assert-root-shared-ts/present';

export type Clip = {
  name: string;
  hook: string;
  hint: string;
  answer: string;
  draw: (t: number) => string;
  beats?: number[];
};
const pink = '#ff5983',
  blue = '#54eaff',
  gold = '#ffda54',
  green = '#83f68b',
  ink = '#111227';
const pick = <T>(a: readonly T[], i: number) =>
  present(a[i % a.length], 'selection');
const list = (n: number, fn: (i: number) => string) =>
  Array.from({ length: n }, (_, i) => fn(i)).join('');
const box = (
  [x, y]: readonly [number, number],
  w: number,
  h: number,
  c: string
) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="13" fill="${c}"/>`;
const dot = (x: number, y: number, r: number, c: string) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
const text = (
  [x, y]: readonly [number, number],
  s: string,
  size = 60,
  c = 'white'
) =>
  `<text x="${x}" y="${y + size * 0.34}" text-anchor="middle" font-family="DejaVu Sans" font-weight="bold" font-size="${size}" fill="${c}">${s}</text>`;
const grid = (n: number) =>
  list(n * n, (i) =>
    box(
      [((i % n) * 800) / n + 3, (Math.floor(i / n) * 800) / n + 3],
      800 / n - 6,
      800 / n - 6,
      ((i % n) + Math.floor(i / n)) % 2 ? '#303757' : '#222845'
    )
  );
const progress = (t: number) => Math.min(1, Math.max(0, (t - 6) / 2));
const ring = (x: number, y: number, t: number) =>
  `<circle cx="${x}" cy="${y}" r="${48 + 4 * Math.sin(t * 6)}" fill="none" stroke="${t >= 6 ? green : gold}" stroke-width="6"/>`;
function value<T>(result: Validation<T>) {
  if (!result.valid) throw Error('Invalid warehouse replay');
  return result.value;
}
function warehouse(day: number): Clip {
  const puzzle = pick(
    sokobanWarehousePacks
      .flatMap((p) => p.puzzles)
      .filter((p) => p.witness.length <= 18),
    day
  );
  const board = value(decodeSokobanBoard(puzzle.definition));
  let state = value(initialSokobanPosition(board));
  const states = [state];
  for (const move of puzzle.witness) {
    state = value(
      applySokobanMove(board, state, value(decodeSokobanAction(move)))
    );
    states.push(state);
  }
  if (!sokobanComplete(board, state)) throw Error('Unsolved warehouse');
  const { width, height, squares } = board;
  const size = 800 / Math.max(width, height);
  const floor = squares
    .map((s, i) =>
      s === 'outside'
        ? ''
        : box(
            [(i % width) * 100 + 2, Math.floor(i / width) * 100 + 2],
            96,
            96,
            s === 'wall' ? '#515878' : '#242741'
          ) +
          (s === 'goal'
            ? dot(
                (i % width) * 100 + 50,
                Math.floor(i / width) * 100 + 50,
                25,
                green
              )
            : '')
    )
    .join('');
  return {
    name: 'Sokoban',
    hook: 'Can you park it?',
    hint: 'Push each box onto a green dot.',
    answer: puzzle.witness.length + ' moves',
    draw(t) {
      const { worker, crates } = pick(
        states,
        Math.floor(
          Math.max(0, Math.min(1, (t - 3) / 5)) * puzzle.witness.length
        )
      );
      return `<g transform="translate(${400 - (width * size) / 2} ${400 - (height * size) / 2}) scale(${size / 100})">${floor}${crates.map(({ x, y }) => box([x * 100 + 10, y * 100 + 10], 80, 80, squares[y * width + x] === 'goal' ? green : gold) + text([x * 100 + 50, y * 100 + 50], '×', 65, ink)).join('')}${dot(worker.x * 100 + 50, worker.y * 100 + 50, 34, pink)}</g>`;
    },
  };
}

type RandomIndex = (limit: number) => number;
function knight(rand: RandomIndex, day: number): Clip {
  const x = 2 + (day % 4),
    y = 2 + rand(4),
    dx = rand(2) ? 1 : 2,
    dy = 3 - dx;
  const a = x + dx * (rand(2) ? 1 : -1),
    b = y + dy * (rand(2) ? 1 : -1);
  return {
    name: 'Chess',
    hook: 'Which pawn?',
    hint: 'One knight move. One capture.',
    answer: 'Knight takes ' + String.fromCharCode(97 + a) + (8 - b),
    draw(t) {
      const p = progress(t);
      return (
        grid(8) +
        [
          [a, b],
          [x - 2, y - 2],
          [x + 2, y + 2],
          [x + 1, y - 1],
        ]
          .map(([u = 0, v = 0]) =>
            t >= 8 && u === a && v === b
              ? ''
              : text([50 + 100 * u, 50 + 100 * v], '♟', 82, pink)
          )
          .join('') +
        text(
          [
            50 + 100 * (x + (a - x) * p),
            50 + 100 * (y + (b - y) * p) - 70 * Math.sin(p * Math.PI),
          ],
          '♞',
          88
        ) +
        (t >= 6 ? ring(50 + 100 * a, 50 + 100 * b, t) : '')
      );
    },
  };
}
function connect(rand: RandomIndex, day: number): Clip {
  const col = rand(4),
    gap = 1 + (day % 2);
  const extra = Array.from({ length: 7 }, (_, i) => i).filter(
    (i) => i < col || i >= col + 4
  );
  const top = pick(extra, rand(3)),
    other = pick(
      extra.filter((i) => i !== top),
      rand(2)
    );
  return {
    name: 'Connect Four',
    hook: 'Red to win',
    hint: 'Which column makes four?',
    answer: 'Column ' + (col + gap + 1),
    draw(t) {
      return (
        list(7, (i) => text([58 + 114 * i, 58], String(i + 1), 46)) +
        list(42, (i) => {
          const c = i % 7,
            r = Math.floor(i / 7);
          const red =
            (r === 5 && c >= col && c < col + 4 && c !== col + gap) ||
            (r === 4 && c === top);
          const yellow =
            (r === 5 && (c < col || c >= col + 4)) || (r === 4 && c === other);
          return dot(
            58 + c * 114,
            160 + r * 114,
            51,
            red ? pink : yellow ? gold : '#303757'
          );
        }) +
        (t >= 6
          ? dot(58 + (col + gap) * 114, 120 + 610 * progress(t) ** 2, 51, pink)
          : '') +
        (t >= 8
          ? list(4, (i) => dot(58 + (col + i) * 114, 730, 14, 'white'))
          : '')
      );
    },
  };
}
function fleet(rand: RandomIndex): Clip {
  const row = rand(8),
    start = rand(5),
    flip = rand(2);
  return {
    name: 'Battleship',
    hook: 'Fire one shot',
    hint: 'Finish the four-cell ship.',
    answer:
      'Target ' +
      String.fromCharCode(65 + (flip ? row : start + 3)) +
      (flip ? start + 4 : row + 1),
    draw(t) {
      const cell = (i: number) =>
        [
          50 + 100 * (flip ? row : start + i),
          50 + 100 * (flip ? start + i : row),
        ] as const;
      return (
        grid(8) +
        list(3, (i) => text(cell(i), '×', 85, pink)) +
        (start ? dot(...cell(-1), 13, 'white') : '') +
        list(
          8,
          (i) =>
            text([50 + 100 * i, -7], String.fromCharCode(65 + i), 24) +
            text([-12, 50 + 100 * i], String(i + 1), 24)
        ) +
        (t >= 6 ? ring(...cell(3), t) : '') +
        (t >= 8 ? text(cell(3), '×', 85, pink) : '')
      );
    },
  };
}
function cards(rand: RandomIndex): Clip {
  const lead = rand(4),
    winner = rand(4);
  const ranks = [2 + rand(4), 6 + rand(3), 9 + rand(3), 12 + rand(3)];
  return {
    name: 'Hearts',
    hook: 'Who takes it?',
    hint: 'Card 1 led. Follow the suit.',
    answer: 'Card ' + (winner + 1) + ' wins',
    draw(t) {
      return list(4, (i) => {
        const suit =
          i === 0 || i === winner || i === (winner + 1) % 4
            ? lead
            : (lead + 1) % 4;
        const rank = pick(ranks, (i - winner + 7) % 4);
        const color = suit < 2 ? '#c72d55' : ink;
        const left = 92 + (i % 2) * 330,
          top = 35 + Math.floor(i / 2) * 380;
        return (
          box([left, top], 286, 330, t >= 6 && i === winner ? green : 'white') +
          text(
            [left + 53, top + 56],
            String(rank < 11 ? rank : pick(['J', 'Q', 'K', 'A'], rank - 11)),
            50,
            color
          ) +
          text(
            [left + 143, top + 173],
            pick(['♥', '♦', '♣', '♠'], suit),
            139,
            color
          ) +
          text([left + 143, top + 289], 'CARD ' + (i + 1), 29, ink)
        );
      });
    },
  };
}
function wordsChallenge(rand: RandomIndex, day: number): Clip {
  const words =
    'PLANET ROCKET CASTLE BRIDGE BRIGHT STREAM WINTER POCKET GARDEN SUNSET FOREST PURPLE ORANGE SILVER HUNTER BOTTLE PUZZLE DRAGON TURTLE SPRING CAMERA MARKET COFFEE ISLAND WINDOW FLOWER PIRATE COOKIE BUTTER MONKEY CARROT RABBIT'.split(
      ' '
    );
  const word = pick(words, day);
  const letters = [...word];
  for (let i = 5; i > 0; i--) {
    const j = rand(i);
    [letters[i], letters[j]] = [pick(letters, j), pick(letters, i)];
  }
  if (letters.join('') === word) letters.push(...letters.splice(0, 1));
  return {
    name: 'Word Tiles',
    hook: 'Unscramble this',
    hint: 'Use all six letters.',
    answer: word,
    draw(t) {
      return list(6, (i) => {
        const shown = t >= 6 + i / 3;
        return (
          box(
            [13 + i * 131, 300 + 12 * Math.sin(i + t * 4)],
            119,
            144,
            shown ? green : gold
          ) +
          text(
            [72 + i * 131, 372 + 12 * Math.sin(i + t * 4)],
            shown ? word.charAt(i) : pick(letters, i),
            81,
            ink
          )
        );
      });
    },
  };
}
function race(rand: RandomIndex): Clip {
  const gate = rand(7) + 1,
    pawn = (gate + 2 + rand(5)) % 9;
  return {
    name: 'Quoridor',
    hook: 'Left or right?',
    hint: 'Race to the top through the gap.',
    answer: gate < pawn ? 'Go left' : 'Go right',
    draw(t) {
      const p = progress(t);
      return (
        grid(9) +
        list(9, (i) => dot(((i + 0.5) * 800) / 9, 44, 8, green)) +
        list(9, (i) =>
          i === gate ? '' : box([(i * 800) / 9, 347], 89, 17, gold)
        ) +
        dot(
          ((0.5 + pawn + (gate - pawn) * Math.min(1, p * 2)) * 800) / 9,
          755 - 711 * Math.max(0, p * 2 - 1),
          31,
          pink
        )
      );
    },
  };
}
function rally(rand: RandomIndex): Clip {
  const high = rand(2),
    slope = 900 + rand(210);
  return {
    name: 'Pong',
    hook: 'High or low?',
    hint: 'Where will the ball hit the right side?',
    answer: high ? 'High!' : 'Low!',
    draw(t) {
      const p = t < 6 ? Math.min(t / 4, 0.32) : 0.32 + 0.68 * progress(t);
      const h = 22 + Math.abs(328 - slope * p);
      return (
        box([0, 0], 800, 800, '#202943') +
        list(16, (i) => box([394, i * 50], 12, 24, '#424d74')) +
        box([5, 270], 22, 160, blue) +
        box(
          [
            773,
            Math.min(
              640,
              Math.max(
                0,
                320 +
                  (high ? 1 : -1) *
                    (400 - (22 + Math.abs(328 - slope))) *
                    progress(t)
              )
            ),
          ],
          22,
          160,
          pink
        ) +
        dot(48 + 704 * p, high ? 800 - h : h, 21, gold)
      );
    },
  };
}
function cycles(rand: RandomIndex): Clip {
  const lose = rand(2),
    turn = 210 + rand(175);
  return {
    name: 'Light Cycles',
    hook: 'Who crashes?',
    hint: 'Blue or pink? Watch the trails.',
    answer: lose ? 'Pink crashes' : 'Blue crashes',
    draw(t) {
      const length =
        t < 6 ? Math.min(420, t * 115) : 420 + (turn + 160) * progress(t);
      return (
        grid(10) +
        list(
          2,
          (i) =>
            `<g transform="${i ? 'translate(800 800) rotate(180)' : ''}"><path d="M40 160 H${turn} V360 H${i === lose ? turn + 110 : 760} ${i === lose ? 'V160 h-110' : ''}" fill="none" stroke="${i ? pink : blue}" stroke-width="22" stroke-linejoin="round" stroke-dasharray="${length} 2000"/>${i === lose && t >= 8 ? ring(turn, 160, t) : ''}</g>`
        )
      );
    },
  };
}
export function challenges(day: number): Clip[] {
  // Stable daily choices so retries reproduce the same challenges.
  let seed = day;
  const rand = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * n);
  };
  return [
    knight(rand, day),
    connect(rand, day),
    fleet(rand),
    cards(rand),
    wordsChallenge(rand, day),
    warehouse(day),
    race(rand),
    rally(rand),
    cycles(rand),
  ];
}
