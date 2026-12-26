import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@product/game-session-client/game-frame-empty';
import { cleanup, screen } from '@solidjs/testing-library';
import { frameProps, mountFrame, playSeat, record } from './frame-fixture';

afterEach(cleanup);

const game = {
  goal: 'Reach the hill first.',
  ruleReminder: 'Leave everyone a path to the hill.',
};
const companion = {
  line: { message: 'Try the left path.' },
  canHint: true,
  onHint: () => undefined,
};
const line = () => screen.getByTestId('companion-line').textContent;

test('an unscored bot duel keeps the player row so the board never moves when a figure appears, at both widths', () => {
  const bot = playSeat('black', 'Bot', { holder: { kind: 'bot' } });
  const near = playSeat('white', 'avery', { deciding: true });
  const table = { shape: 'strip', near, others: [bot] } as const;
  for (const width of [390, 1440] as const) {
    mountFrame(() => frameProps({ ...game, table }), width, 'vs-bot');
    expect(document.querySelector('[data-game-players]')).toBeInTheDocument();
    expect(line()).toContain(game.ruleReminder);
    expect(screen.getByTestId('story-board')).toBeInTheDocument();
    cleanup();
  }
});

test('a zero score, a running clock, and a second bot all keep the player row', () => {
  const bot = playSeat('black', 'Bot', { holder: { kind: 'bot' } });
  for (const others of [
    [{ ...bot, stat: { label: 'Points', value: '0' } }],
    [{ ...bot, clock: { value: '5:00', active: true } }],
    [bot, { ...bot, plainName: 'Another bot' }],
  ]) {
    const near = playSeat('white', 'avery');
    const table = { shape: 'strip', near, others } as const;
    mountFrame(() => frameProps({ ...game, table }), 390, 'vs-bot');
    expect(document.querySelector('[data-game-players]')).toBeInTheDocument();
    cleanup();
  }
});

test('a new mode can have a companion without analysis or a move record', () => {
  mountFrame(() => frameProps({ ...game, record: null }), 390, 'vs-bot');
  expect(line()).toContain(game.goal);
});

test('human play and spectators have no companion even when a hint is available', () => {
  for (const viewerSide of ['white', null] as const) {
    mountFrame(() =>
      frameProps({ ...game, viewerSide, companion, record: record(['A']) })
    );
    expect(screen.queryByTestId('companion-line')).toBeNull();
    expect(document.querySelector('[data-game-slot="companion"]')).toBeNull();
    expect(screen.queryByText(game.ruleReminder)).toBeNull();
    cleanup();
  }
});

test('private bot guidance replaces the public reminder', () => {
  mountFrame(() => frameProps({ ...game, companion }), 390, 'vs-bot');
  expect(line()).toContain(companion.line.message);
  expect(screen.getAllByTestId('companion-line')).toHaveLength(1);
});

test('draw decisions keep both actions without companion dialogue', () => {
  mountFrame(() =>
    frameProps({ ...game, play: { ...FRAME_NO_PLAY, canAnswerDraw: true } })
  );
  expect(screen.queryByTestId('companion-line')).toBeNull();
  expect(screen.getByTestId('game-session-agree')).toBeVisible();
  expect(screen.getByTestId('game-session-reject')).toBeVisible();
});

test('bot games without analysis still offer guidance', () => {
  mountFrame(() => frameProps({ record: null }), 390, 'vs-bot');
  expect(line()).toContain('Select a move');
});

test('board workspaces reserve the companion for bot games at either width', () => {
  const props = () =>
    frameProps({ ...game, playfield: 'board-and-rack', record: record(['A']) });
  for (const width of [390, 1440] as const) {
    mountFrame(props, width, 'vs-human');
    expect(screen.queryByTestId('companion-line')).toBeNull();
    cleanup();
    mountFrame(props, width, 'vs-bot');
    expect(line()).toContain(game.ruleReminder);
    cleanup();
  }
});
