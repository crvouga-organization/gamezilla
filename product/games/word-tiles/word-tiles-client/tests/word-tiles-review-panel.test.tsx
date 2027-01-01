import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import type { RecordedMove } from '@platform/turn-game-shared/game-rules';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { WORD_TILES_RULES } from '@product/word-tiles-shared/word-tiles-rules';
import type { WordTilesSeatCount } from '@product/word-tiles-shared/word-tiles-ruleset';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush, Loading } from 'solid-js';
import {
  wordTiles3GameClient,
  wordTiles4GameClient,
  wordTilesGameClient,
} from '../src/word-tiles-game-client';

const clients = {
  2: wordTilesGameClient,
  3: wordTiles3GameClient,
  4: wordTiles4GameClient,
};

type Source = 'local' | 'matched' | 'missing';

function settledActions(seats: WordTilesSeatCount, plays: string[]) {
  const end = Array.from({ length: seats }, () => 9).join(',');
  return [...plays, 'pass', 'pass', 'pass', 'pass', 'pass', `pass;end:${end}`];
}

function historyRecord(
  seats: WordTilesSeatCount,
  actions: string[],
  source: Source
) {
  const rules = WORD_TILES_RULES[seats];
  const position = rules.replay(actions, actions.length);
  const moves =
    source === 'matched'
      ? rules.moves(position, actions.join(' '), [])
      : rules.moves(position, '', actions);
  return { moves, position, ...displayedHistory(moves, source) };
}

function displayedHistory(moves: readonly RecordedMove[], source: Source) {
  const [ply, seek] = createSignal(moves.length);
  const [history, setMoves] = createSignal(
    source === 'missing' ? undefined : moves
  );
  const playedMoves = () => history()?.slice(0, ply());
  const log = () => playedMoves()?.map((move) => move.action);
  function setHistory(actions: string[] | undefined) {
    setMoves(
      actions?.map((action, index) => ({
        ...present(moves[index], 'recorded move'),
        action,
      }))
    );
  }
  return { ply, seek, playedMoves, log, setHistory };
}

async function board(
  seats: WordTilesSeatCount,
  plays: string[],
  source: Source = 'local',
  ending: 'settled' | 'external' = 'settled'
) {
  const settled = ending === 'settled';
  const record = historyRecord(
    seats,
    settled ? settledActions(seats, plays) : plays,
    source
  );
  const { moves, position, ply, seek, playedMoves, log, setHistory } = record;
  const [completed, setCompleted] = createSignal<boolean | undefined>(false);
  const [interactive, setInteractive] = createSignal(false);
  const [names, setNames] = createSignal<GameBoardProps['seats']>();
  const Board = clients[seats].presentation.Board;
  const current = () => moves[ply() - 1];
  const sent: string[] = [];
  const { clock, timers } = createHarnessClock();
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <IdProvider createId={() => 'id'} random={() => 0.5}>
        <TaskContext>
          <Loading fallback={null}>
            <Board
              position={current()?.after ?? moves[0]?.before ?? position}
              playedMoves={playedMoves()}
              completedReplay={completed() && ply() === moves.length}
              seats={names()}
              lastAction={current()?.action ?? null}
              orientation="white"
              interactive={interactive()}
              syncKey={0}
              testId="wt"
              setup={null}
              hand="11,0,82,98,25,77,69"
              committed={[]}
              commitment={null}
              onAction={(action) => sent.push(action)}
            />
          </Loading>
        </TaskContext>
      </IdProvider>
    </ClockProvider>
  ));
  if (settled) await view.findByText('Final scoring');
  else await view.findByTestId('wt-cell-h8');
  return {
    view,
    sent,
    seek,
    log,
    setCompleted,
    setHistory,
    setInteractive,
    setNames,
  };
}

for (const seats of [2, 3, 4] as const)
  test(`${seats} seats review only public plays at the last move after a resignation or timeout`, async () => {
    const plays = ['play:g8C.h8A.i8T', 'play:h9X.i9I'];
    const replay = await board(
      seats,
      plays,
      seats === 3 ? 'local' : 'matched',
      'external'
    );
    const { view, seek, setCompleted, setInteractive, sent } = replay;
    const review = () => view.queryByTestId('wt-review-scoring');
    expect(review()).toBeNull();
    setCompleted(false);
    flush();
    expect(review()).toBeNull();
    setCompleted(true);
    setInteractive(true);
    flush();
    expect(review()).toBeNull();
    setInteractive(false);
    flush();
    expect(view.queryByText('Final scoring')).toBeNull();
    expect(view.queryByTestId('wt-rack')).toBeNull();
    fireEvent.click(view.getByTestId('wt-review-scoring'));
    flush();
    expect(view.getByRole('dialog').textContent).toContain(
      'Turn 2 · Teal · 22 points'
    );
    expect(view.queryByTestId('wt-review-rack')).toBeNull();
    seek(1);
    flush();
    expect(replay.log()).toEqual(plays.slice(0, 1));
    expect(view.queryByRole('dialog')).toBeNull();
    expect(review()).toBeNull();
    expect(view.queryByTestId('wt-rack')).toBeNull();
    expect(view.getByTestId('wt-cell-i9').getAttribute('data-state')).toBe(
      'empty'
    );
    seek(2);
    flush();
    expect(review()).toBeVisible();
    expect(view.queryByRole('dialog')).toBeNull();
    expect(sent).toEqual([]);
  });

test('an external ending needs complete, matching public actions even on the final board', async () => {
  const plays = ['play:g8C.h8A.i8T', 'play:h9X.i9I'];
  const { view, setHistory, setCompleted } = await board(
    3,
    plays,
    'missing',
    'external'
  );
  setCompleted(true);
  for (const log of [
    undefined,
    [],
    plays.slice(0, 1),
    ['play:g8C.h8A.i8T', 'pass'],
    ['swap:11.0', 'pass'],
  ]) {
    setHistory(log);
    flush();
    expect(view.queryByTestId('wt-review-scoring')).toBeNull();
    expect(view.queryByText('Final scoring')).toBeNull();
    expect(view.queryByTestId('wt-rack')).toBeNull();
  }
  setHistory(plays);
  flush();
  fireEvent.click(view.getByTestId('wt-review-scoring'));
  setHistory([]);
  flush();
  expect(view.queryByRole('dialog')).toBeNull();
  expect(view.queryByTestId('wt-review-scoring')).toBeNull();
});

test('matched PGN alone supplies public scoring plays through the displayed turn', async () => {
  const { view, seek, log } = await board(
    2,
    ['play:g8C.h8A.i8T', 'play:h9X.i9I'],
    'matched'
  );
  fireEvent.click(view.getByTestId('wt-review-scoring'));
  flush();
  expect(view.getByRole('dialog').textContent).toContain(
    'Turn 2 · Teal · 22 points'
  );
  expect(view.queryByTestId('wt-review-rack')).toBeNull();
  seek(1);
  flush();
  expect(log()).toEqual(['play:g8C.h8A.i8T']);
  expect(view.queryByRole('dialog')).toBeNull();
  expect(view.queryByTestId('wt-review-scoring')).toBeNull();
  expect(view.queryByTestId('wt-rack')).toBeNull();
  expect(view.getByTestId('wt-cell-i9').getAttribute('data-state')).toBe(
    'empty'
  );
  seek(0);
  flush();
  expect(log()).toEqual([]);
});

for (const seats of [2, 3, 4] as const)
  test(`${seats} seats review a crossing and compare boards without replaying a private rack`, async () => {
    const { view, sent, seek } = await board(seats, [
      'play:g8C.h8A.i8T',
      ...Array.from({ length: seats - 2 }, (_, i) =>
        i === 0 ? 'swap:2' : 'pass'
      ),
      'play:h9X.i9I',
    ]);
    const player = { 2: 'Teal', 3: 'Violet', 4: 'Coral' }[seats];
    fireEvent.click(view.getByTestId('wt-review-scoring'));
    flush();
    const dialog = view.getByRole('dialog');
    expect(dialog.textContent).toContain(
      `Turn ${seats} · ${player} · 22 points`
    );
    expect(dialog.textContent).toContain(
      'XI across · 8 + 1 × 2 = 10 · i9 double letter'
    );
    expect(dialog.textContent).toContain('AX down · 1 + 8 = 9');
    expect(dialog.textContent).toContain(
      'TI down · 1 + 1 × 2 = 3 · i9 double letter'
    );
    expect(dialog.textContent).not.toContain('h8 double word');
    expect(dialog.querySelector('[data-testid$="-rack"]')).toBeNull();
    const state = (square: string) =>
      view.getByTestId(`wt-review-cell-${square}`).getAttribute('data-state');
    expect(state('i9')).toBe('recent');
    fireEvent.click(view.getByText('Show board before play'));
    expect(state('i9')).toBe('empty');
    expect(state('h8')).toBe('committed');
    fireEvent.click(view.getByText('Next'));
    expect(state('h8')).toBe('recent');
    expect(dialog.textContent).toContain(
      'CAT across · (3 + 1 + 1) × 2 = 10 · h8 double word'
    );
    fireEvent.click(view.getByText('Previous'));
    expect(state('i9')).toBe('recent');
    expect(sent).toEqual([]);
    seek(1);
    flush();
    expect(view.queryByTestId('wt-review-scoring')).toBeNull();
    expect(view.queryByTestId('wt-review-cell-i9')).toBeNull();
  });

test('search the score list by word and jump straight to that board', async () => {
  const { view } = await board(2, [
    'play:g8C.h8A.i8T',
    'play:h9X.i9I',
    'play:j8S',
  ]);
  fireEvent.click(view.getByTestId('wt-review-scoring'));
  fireEvent.click(
    view.getByRole('button', { name: /^Plays by score, highest first / })
  );
  fireEvent.input(view.getByRole('searchbox'), { target: { value: 'cats' } });
  fireEvent.click(view.getByRole('option'));
  expect(view.getByTestId('wt-review-cell-j8').getAttribute('data-state')).toBe(
    'recent'
  );
  expect(view.getByText('Turn 3 · Amber · 8 points')).toBeDefined();
  expect(view.getByText(/j8 triple letter/)).toBeDefined();
});

test('seven tiles and a blank show the placement bonus separately from final scoring', async () => {
  const { view } = await board(2, ['play:d8R.e8E.f8T.g8A.h8i.i8N.j8S']);
  fireEvent.click(view.getByTestId('wt-review-scoring'));
  flush();
  const dialog = view.getByRole('dialog');
  expect(dialog.textContent).toContain('70 points');
  expect(dialog.textContent).toContain('h8 blank scores 0');
  expect(dialog.textContent).toContain('All seven tiles · +50');
  fireEvent.click(view.getByTestId('wt-review-close'));
  expect(view.getByText('Final scoring')).toBeDefined();
});

test('final scoring and the scoring plays name the players the table names, not their seat colours', async () => {
  const { view, setNames } = await board(2, [
    'play:g8C.h8A.i8T',
    'play:h9X.i9I',
  ]);
  setNames([
    { side: 'white', name: 'avery' },
    { side: 'black', name: 'jordan_plays' },
  ]);
  flush();
  expect(view.getByText(/^jordan_plays · /)).toBeDefined();
  expect(view.queryByText(/^Teal · /)).toBeNull();
  fireEvent.click(view.getByTestId('wt-review-scoring'));
  flush();
  expect(view.getByRole('dialog').textContent).toContain(
    'Turn 2 · jordan_plays · 22 points'
  );
});

test('missing public history still shows settlement without a review button', async () => {
  const { view } = await board(2, ['play:g8C.h8A.i8T'], 'missing');
  expect(view.getByText('Final scoring')).toBeDefined();
  expect(view.queryByTestId('wt-review-scoring')).toBeNull();
});

type ReviewView = Awaited<ReturnType<typeof board>>['view'];

async function practice(view: ReviewView) {
  fireEvent.click(view.getByTestId('wt-review-scoring'));
  fireEvent.click(await view.findByText('Try another play'));
  await view.findByText('Choose a tile, then a square.');
  return (tile: number, cell: string) => {
    fireEvent.click(view.getByTestId(`wt-practice-rack-${tile}`));
    fireEvent.click(view.getByTestId(`wt-practice-cell-${cell}`));
    flush();
  };
}

test('try the public TAX tiles on a triple letter and leave the matched game unchanged', async () => {
  const { view, sent, log } = await board(2, ['play:g8T.h8A.i8X'], 'matched');
  const original = log();
  const place = await practice(view);
  const dialog = view.getByRole('dialog');
  expect(document.activeElement).toBe(view.getByTestId('wt-practice-rack-0'));
  expect(dialog.textContent).toContain(
    'Original play · TAX 10 × 2 = 20 points'
  );
  expect(view.queryByTestId('wt-practice-rack-98')).toBeNull();
  expect(view.queryByTestId('wt-practice-rack-11')).toBeNull();
  place(80, 'h8');
  place(0, 'i8');
  expect(dialog.textContent).toContain('16 points below the original');
  place(94, 'j8');
  expect(dialog.textContent).toContain('TAX 26 × 2 = 52 points');
  expect(dialog.textContent).toContain('You beat the original by 32 points.');
  expect(dialog.textContent).toContain('j8 triple letter');
  fireEvent.click(view.getByText('Recall tiles'));
  expect(dialog.textContent).not.toContain('You beat');
  place(80, 'g8');
  place(0, 'h8');
  place(94, 'i8');
  expect(dialog.textContent).toContain('You found the original play.');
  fireEvent.click(view.getByText('Back to scoring plays'));
  flush();
  expect(document.activeElement).toBe(
    view.getByRole('button', { name: 'Try another play' })
  );
  expect(view.queryByTestId('wt-practice-rack')).toBeNull();
  expect(view.getByTestId('wt-review-cell-i8').getAttribute('data-state')).toBe(
    'recent'
  );
  fireEvent.click(view.getByTestId('wt-review-close'));
  expect(view.getByTestId('wt-cell-j8').getAttribute('data-state')).toBe(
    'empty'
  );
  expect(log()).toEqual(original);
  expect(sent).toEqual([]);
});

test('practice keeps older tiles fixed and checks every cross word before a comparison', async () => {
  const { view, setCompleted, sent, seek } = await board(
    3,
    ['play:g8C.h8A.i8T', 'play:h9X.i9I'],
    'matched',
    'external'
  );
  setCompleted(true);
  flush();
  const place = await practice(view);
  expect(
    view.getByTestId('wt-practice-cell-h8').getAttribute('data-state')
  ).toBe('committed');
  expect(view.queryByTestId('wt-practice-rack-0')).toBeNull();
  const dialog = view.getByRole('dialog');
  place(94, 'a1');
  expect(dialog.textContent).toContain('Join your word');
  fireEvent.click(view.getByText('Recall tiles'));
  place(94, 'g9');
  place(36, 'h9');
  expect(dialog.textContent).toContain('Not in the word list: CX');
  expect(dialog.textContent).not.toContain('below the original');
  fireEvent.click(view.getByText('Recall tiles'));
  place(94, 'h9');
  place(36, 'i9');
  expect(dialog.textContent).toContain('XI 10 + AX 9 + TI 3 = 22 points');
  expect(dialog.textContent).toContain('You found the original play.');
  seek(1);
  flush();
  expect(view.queryByRole('dialog')).toBeNull();
  expect(view.queryByTestId('wt-practice-rack')).toBeNull();
  expect(sent).toEqual([]);
});

test('a public blank can be reassigned for a different play worth the same score', async () => {
  const { view, sent } = await board(4, ['play:g8C.h8a.i8T']);
  const place = await practice(view);
  expect(view.queryByTestId('wt-practice-rack-0')).toBeNull();
  place(11, 'g8');
  place(98, 'h8');
  fireEvent.click(view.getByTestId('wt-practice-blank-O'));
  place(80, 'i8');
  const dialog = view.getByRole('dialog');
  expect(dialog.textContent).toContain('COT 4 × 2 = 8 points');
  expect(dialog.textContent).toContain('h8 blank scores 0');
  expect(dialog.textContent).toContain('A different play for the same score.');
  fireEvent.click(view.getByTestId('wt-review-close'));
  fireEvent.click(view.getByTestId('wt-review-scoring'));
  expect(view.queryByTestId('wt-practice-rack')).toBeNull();
  expect(view.getByRole('dialog').textContent).toContain('CAT across');
  expect(sent).toEqual([]);
});

test('an invalid crossing in the original record cannot become a practice target', async () => {
  await WORD_TILES_RULES[2].prepare?.();
  const { view } = await board(
    2,
    ['play:g8C.h8A.i8T', 'play:g9X.h9I'],
    'matched'
  );
  fireEvent.click(view.getByTestId('wt-review-scoring'));
  flush();
  expect(view.getByRole('dialog').textContent).toContain('CX down');
  expect(view.queryByText('Try another play')).toBeNull();
  expect(view.getByRole('dialog').textContent).toContain(
    "word list doesn't include CX"
  );
});

test('an accepted WN stays in history without blocking practice of the listed OWN extension', async () => {
  const actions = [
    'r1.double~play:h8W.i8N',
    'r1.double~accept',
    'r1.double~play:g8O',
    'r1.double~accept',
  ];
  const { view, setCompleted, log, sent } = await board(
    2,
    actions,
    'matched',
    'external'
  );
  setCompleted(true);
  flush();
  fireEvent.click(view.getByTestId('wt-review-scoring'));
  const dialog = view.getByRole('dialog');
  expect(dialog.textContent).toContain('WN across');
  expect(dialog.textContent).toContain("word list doesn't include WN");
  expect(view.queryByText('Try another play')).toBeNull();
  fireEvent.click(view.getByText('Next'));
  expect(dialog.textContent).toContain('OWN across');
  fireEvent.click(view.getByText('Try another play'));
  expect(view.getByText(/Original play · OWN/)).toBeVisible();
  fireEvent.click(view.getByTestId('wt-practice-rack-59'));
  fireEvent.click(view.getByTestId('wt-practice-cell-g8'));
  expect(dialog.textContent).toContain('You found the original play.');
  fireEvent.click(view.getByText('Back to scoring plays'));
  expect(dialog.textContent).toContain('OWN across');
  fireEvent.click(view.getByText('Previous'));
  expect(view.queryByText('Try another play')).toBeNull();
  expect(log()).toEqual(actions);
  expect(sent).toEqual([]);
});

test('a broken history entry disables review without losing final scoring', async () => {
  const { view, setHistory } = await board(3, ['play:g8C.h8A.i8T']);
  await practice(view);
  setHistory(Array<string>(7));
  flush();
  expect(view.queryByRole('dialog')).toBeNull();
  expect(view.queryByTestId('wt-review-scoring')).toBeNull();
  expect(view.getByText('Final scoring')).toBeDefined();
});

test('the displayed moves alone support a mini-board challenge review and strict practice', async () => {
  const { view, setCompleted, sent } = await board(
    2,
    ['mini.short.five~play:e6C.f6A.g6T', 'mini.short.five~overruled'],
    'local',
    'external'
  );
  setCompleted(true);
  flush();
  expect(view.queryByTestId('wt-rack')).toBeNull();
  const place = await practice(view);
  place(11, 'e6');
  place(0, 'f6');
  place(80, 'g6');
  const dialog = view.getByRole('dialog');
  expect(dialog.textContent).toContain('You found the original play.');
  expect(dialog.textContent).toContain('f6 double word');
  expect(dialog.textContent).toContain(
    'Turn 1 · Original play · CAT 5 × 2 = 10 points'
  );
  expect(sent).toEqual([]);
});

test('a waiting player retains their live rack until opening replay', async () => {
  const { view, setCompleted } = await board(
    2,
    ['play:g8C.h8A.i8T'],
    'matched',
    'external'
  );
  setCompleted(undefined);
  flush();
  expect(view.getByTestId('wt-rack')).toBeVisible();
  setCompleted(false);
  flush();
  expect(view.queryByTestId('wt-rack')).toBeNull();
});
