import { describe, expect, test } from 'bun:test';
import { startRun } from '@libs/chess-puzzle-shared-ts/study-run';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { KvProvider } from '@pkgs/kv-root-client-ts/solid';
import { waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { chessSavedKv } from '../src/chess-saved-preferences.example';
import {
  continuations,
  type Entry,
  isBook,
  MAX_PLIES,
  remember,
  type StudyBook,
  useStudyBook,
} from '../src/study-book';
import { play, START, tactics, trace } from '../src/study-lines';
import {
  type Session,
  type StudyState,
  useStudySession,
} from '../src/study-session';

const branch = (...actions: string[]): Entry => ({
  position: START,
  actions,
  result: 'branch',
});
const notation = (move: { san: string }) => move.san;
describe('study paths', () => {
  test('all exercises have legal solutions and recorded replies', () => {
    expect(
      tactics().map((line) => trace(line.position, line.actions).map(notation))
    ).toEqual([
      ['Ne7+', 'Kh8', 'Nxc8'],
      ['Re8#'],
      ['Qh4#'],
      ['Qxe8#'],
      ['b8=N+', 'Ke8', 'Nxc6'],
      ['Qg8+', 'Rxg8', 'Nf7#'],
    ]);
  });
  test('illegal and stale lines cannot replay a partial solution', () => {
    expect(play(START, 'e2e5')).toBeNull();
    expect(trace(START, ['e2e4', 'e2e3'])).toEqual([]);
    expect(isBook([branch('g1f3')])).toBe(true);
    for (const item of [
      branch(),
      branch('invalid'),
      branch(...Array<string>(MAX_PLIES + 1).fill('a1a2')),
      { ...branch('a1a2'), position: 'bad' },
      { ...branch('a1a2'), result: 42 },
    ])
      expect(isBook([item])).toBe(false);
    expect(isBook(Array<Entry>(49).fill(branch('e2e4')))).toBe(false);
  });
  test('diverging replies remain reachable while extensions replace prefixes', () => {
    const first = branch('e2e4');
    const fen = play(START, 'e2e4')?.fen ?? '';
    const book = [
      first,
      branch('e2e4', 'c7c5'),
      branch('e2e4', 'e7e5'),
      branch('d2d4'),
    ].reduce<readonly Entry[]>(remember, []);
    expect(book).toHaveLength(3);
    expect(continuations(book, first, fen).map((m) => m.san)).toEqual([
      'e5',
      'c5',
    ]);
    expect(continuations(book, branch(), START).map((m) => m.san)).toEqual([
      'd4',
      'e4',
    ]);
    const updated = remember(remember(book, { ...first, result: 'retry' }), {
      ...first,
      result: 'solved',
    });
    expect(updated).toHaveLength(4);
    expect(updated[0]?.result).toBe('solved');
  });
});

test('revisiting a branch or its prefix does not consume a saved slot', () => {
  const line = branch('e2e4', 'c7c5', 'g1f3');
  const book = [line, branch('d2d4')];
  expect(remember(book, branch('e2e4'))).toBe(book);
  expect(remember(book, branch('e2e4', 'c7c5'))).toBe(book);
  expect(remember(book, line)).toBe(book);
  expect(remember(book, branch('e2e4', 'e7e5'))).toHaveLength(3);
});

async function session(
  kv = chessSavedKv({}),
  practice = true,
  custom?: Session
) {
  const { clock, timers } = createHarnessClock();
  let state: StudyState | undefined;
  let book: StudyBook | undefined;
  function Probe() {
    const line = tactics()[0];
    if (!line) throw new Error('missing fork');
    book = useStudyBook();
    state = useStudySession(custom ?? { line, practice }, book);
    return null;
  }
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <KvProvider value={kv}>
        <Probe />
      </KvProvider>
    </ClockProvider>
  ));
  await waitFor(() => expect(book?.ready()).toBe(true));
  function current() {
    if (!state || !book) throw new Error('no study');
    return { s: state, book };
  }
  const { s, book: library } = current();
  return {
    s,
    book: library,
    clock,
    close: view.unmount,
    move: (uci: string) => {
      s.attempt(uci);
      flush();
    },
  };
}

test('a missed tactic resets the board and a clean retry upgrades mastery across sessions', async () => {
  const kv = chessSavedKv({});
  const { s, book, clock, move, close } = await session(kv);
  book.save({ ...s.line, result: 'retry' });
  expect(book.progress(s.line)).toBeUndefined();
  move('d5b4');
  expect(s.fen()).toBe(s.line.position);
  expect(s.revision()).toBe(1);
  s.reveal();
  flush();
  expect(s.arrow()).toEqual({ from: 'd5', to: 'e7' });
  move('d5e7');
  expect(s.waiting()).toBe(true);
  move('g8h8');
  expect(s.moves()).toHaveLength(1);
  clock.advance(480);
  flush();
  expect(s.path().actions).toEqual(['d5e7', 'g8h8']);
  move('e7c8');
  expect(s.done()).toBe(true);
  expect(book.result(s.line)).toBe('retry');
  expect(book.progress(s.line)).toMatchObject({ clean: 0, attempts: 1 });
  s.reset();
  flush();
  move('d5e7');
  clock.advance(480);
  flush();
  move('e7c8');
  expect(book.result(s.line)).toBe('solved');
  close();
  const again = await session(kv);
  expect(again.book.result(again.s.line)).toBe('solved');
  expect(again.book.progress(again.s.line)).toMatchObject({
    clean: 1,
    attempts: 2,
  });
  again.close();
});
test('reset and exit cancel an automatic reply', async () => {
  const { s, clock, move, close } = await session();
  move('d5e7');
  s.reset();
  flush();
  clock.advance(600);
  flush();
  expect(s.moves()).toHaveLength(0);
  expect(s.interactive()).toBe(true);
  move('d5e7');
  close();
  expect(clock.pendingOneShotCount()).toBe(0);
});
test('rewind and choose between variations without losing either line', async () => {
  const { s, move, close } = await session(chessSavedKv({}), false);
  move('d5e7');
  move('g8h8');
  s.browse('start');
  flush();
  move('d5f6');
  expect(s.status()).toContain('check');
  s.browse('back');
  flush();
  expect(s.choices().map((m) => m.san)).toEqual(['Nf6+', 'Ne7+']);
  move('d5e7');
  expect(s.choices().map((m) => m.san)).toEqual(['Kh8']);
  close();
});

test('challenge records persist independently of practice mastery and lower scores', async () => {
  const kv = chessSavedKv({});
  const first = await session(kv);
  const record = first.book.runs.record;
  record({ ...startRun('timed', 0), correct: 3, streak: 2 });
  record({ ...startRun('timed', 0), correct: 1, streak: 1 });
  record({ ...startRun('survival', 0), correct: 4, streak: 4 });
  record({ ...startRun('daily', 86400000), correct: 1, streak: 1 });
  flush();
  first.close();
  const again = await session(kv);
  await waitFor(() =>
    expect(again.book.runs.best()).toEqual({
      timed: 3,
      survival: 4,
      daily: 1,
      streak: 4,
    })
  );
  expect(again.book.entries()).toHaveLength(0);
  again.close();
});

function spar(position: string, variant?: Session['variant']) {
  return session(chessSavedKv({}), false, {
    line: { position, actions: [], title: 'Bot', explanation: '' },
    practice: false,
    bot: true,
    variant,
  });
}
test('takebacks cancel pending replies and rewind one completed turn', async () => {
  const { s, clock, move, close } = await spar(
    'bqnnrkrb/pppppppp/8/8/8/8/PPPPPPPP/BQNNRKRB w GEge - 0 1',
    'Chess960'
  );
  move('f1g1');
  expect(s.waiting()).toBe(true);
  move('a7a6');
  s.browse('back');
  clock.advance(600);
  flush();
  expect(s.moves()).toHaveLength(0);
  move('f1g1');
  clock.advance(480);
  flush();
  expect(s.path().actions).toEqual(['f1g1', 'f8g8']);
  s.browse('back');
  flush();
  expect(s.moves()).toHaveLength(0);
  expect(s.bot?.canUndo()).toBe(false);
  close();
});

test('the hill bot enters the center with bare kings and stops at a win', async () => {
  const { s, clock, move, close } = await spar(
    '8/8/4k3/8/8/8/8/K7 w - - 0 1',
    'King of the Hill'
  );
  move('a1a2');
  clock.advance(480);
  flush();
  expect(s.outcome()?.result).toBe('b');
  expect(s.interactive()).toBe(false);
  s.browse('back');
  flush();
  expect(s.outcome()?.result).toBeNull();
  close();
});

test('three-check bot prioritizes a checking continuation', async () => {
  const { s, clock, move, close } = await spar(
    '7k/8/8/8/8/8/6r1/K7 w - - 0 1',
    'Three-check'
  );
  move('a1b1');
  clock.advance(480);
  flush();
  expect(s.outcome()?.checks.b).toBe(1);
  close();
});

test('standard sparring replies are legal and leave the player on move', async () => {
  const { s, clock, move, close } = await spar(
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
  );
  move('e2e4');
  clock.advance(480);
  flush();
  expect(s.moves()).toHaveLength(2);
  expect(s.fen()).toContain(' w ');
  close();
});

test('a bot invited mid-line keeps the entry position on rewind and respects repetition', async () => {
  const line = {
    position: START,
    actions: ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1'],
    title: 'Knights',
    explanation: '',
  };
  const { s, clock, move, close } = await session(chessSavedKv({}), false, {
    line,
    practice: false,
    resume: true,
    bot: true,
  });
  move('f6g8');
  expect(s.status()).toBe('Draw by repetition');
  clock.advance(600);
  flush();
  expect(s.moves()).toHaveLength(8);
  s.browse('start');
  flush();
  expect(s.path().actions).toEqual(line.actions);
  expect(s.interactive()).toBe(true);
  close();
});

test('standard opening repertoires follow the chosen line across takeback', async () => {
  const { s, clock, move, close } = await spar(START);
  for (const [opening, response] of [
    ['e2e4', 'e7e5'],
    ['d2d4', 'd7d5'],
    ['e2e4', 'c7c5'],
    ['d2d4', 'g8f6'],
  ] as const) {
    if (response === 'c7c5') s.bot?.switchStyle();
    move(opening);
    clock.advance(500);
    flush();
    expect(s.path().actions).toEqual([opening, response]);
    s.browse('back');
    flush();
  }
  close();
});
