import { expect, test } from 'bun:test';
import { WORD_TILES_RULES } from '@libs/word-tiles-shared-ts/word-tiles-rules';
import type { WordTilesSeatCount } from '@libs/word-tiles-shared-ts/word-tiles-ruleset';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { renderWithI18n as render } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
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

function historyRecord(
  seats: WordTilesSeatCount,
  plays: string[],
  source: Source
) {
  const end = Array.from({ length: seats }, () => 9).join(',');
  const actions = [
    ...plays,
    'pass',
    'pass',
    'pass',
    'pass',
    'pass',
    `pass;end:${end}`,
  ];
  const rules = WORD_TILES_RULES[seats];
  const position = rules.replay(actions, actions.length);
  if (source === 'matched') {
    const pgn = actions.join(' ');
    return {
      matched: true,
      position,
      pgn,
      moves: rules.moves(position, pgn, []),
    } as const;
  }
  return {
    matched: false,
    moves: rules.moves(position, '', actions),
    position,
    actions: source === 'local' ? actions : undefined,
  } as const;
}

async function board(
  seats: WordTilesSeatCount,
  plays: string[],
  source: Source = 'local'
) {
  const record = historyRecord(seats, plays, source);
  const { moves, position } = record;
  const [ply, seek] = createSignal(moves.length);
  const presentation = clients[seats].presentation;
  const Board = presentation.Board;
  const actions = record.matched
    ? moves.map((move) => present(move.action, 'resolved public action'))
    : record.actions;
  const log = presentation.reviewPublicActions
    ? () => actions?.slice(0, ply()) ?? []
    : undefined;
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
              publicActions={log}
              lastAction={current()?.action ?? null}
              orientation="white"
              interactive={false}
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
  await view.findByText('Final scoring');
  return { view, sent, seek, log };
}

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
  expect(log?.()).toEqual(['play:g8C.h8A.i8T']);
  expect(view.queryByRole('dialog')).toBeNull();
  expect(view.queryByTestId('wt-review-scoring')).toBeNull();
  expect(view.queryByTestId('wt-rack')).toBeNull();
  expect(view.getByTestId('wt-cell-i9').getAttribute('data-state')).toBe(
    'empty'
  );
  seek(0);
  flush();
  expect(log?.()).toEqual([]);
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
    view.getByRole('button', { name: 'Plays by score, highest first' })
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

test('missing public history still shows settlement without a review button', async () => {
  const { view } = await board(2, ['play:g8C.h8A.i8T'], 'missing');
  expect(view.getByText('Final scoring')).toBeDefined();
  expect(view.queryByTestId('wt-review-scoring')).toBeNull();
});
