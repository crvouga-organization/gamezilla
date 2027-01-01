import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@product/game-session-client/game-frame-empty';
import type { GameSessionScreenViewProps } from '@product/game-session-client/game-session-screen-view';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  frameProps,
  mountFrame,
  playSeat,
  record,
  status,
} from './frame-fixture';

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

const waiting = 'Your choice is in. Waiting for others.';
const accepted = playSeat('white', 'avery', { committed: true });
const choosing = playSeat('white', 'avery', { choosing: true });
const chosen = playSeat('black', 'Bot', { committed: true });
const deciding = playSeat('red', 'jordan', { choosing: true });
const fourth = playSeat('blue', 'sam', { committed: true });

const table = (near: typeof accepted) =>
  ({ shape: 'board', near, others: [chosen, deciding, fourth] }) as const;
const tip = {
  topic: 'pass',
  message: 'Pass the queen of spades left.',
  mood: 'calm',
} as const;

function mountChoiceTable() {
  const [changes, change] = createSignal<Partial<GameSessionScreenViewProps>>(
    {}
  );
  mountFrame(
    () =>
      frameProps({
        sides: ['white', 'black', 'red', 'blue'],
        table: table(choosing),
        boardTip: tip,
        companion,
        ...changes(),
      }),
    390,
    'vs-bot'
  );
  return change;
}

test('only a public acknowledgement pauses advice and hints, through reconnect and the next deal', () => {
  const change = mountChoiceTable();
  const hint = () => screen.getByTestId('play-bots-hint');
  expect(line()).toContain(companion.line.message);
  change({ status: status({ sending: true }) });
  flush();
  expect(line()).not.toContain(waiting);
  change({ error: 'Timed out. Try again.' });
  flush();
  expect(line()).toContain(companion.line.message);
  expect(hint()).toBeEnabled();
  for (const connection of ['online', 'waiting', 'online'] as const) {
    change({ table: table(accepted), connection });
    flush();
    expect(line()).toContain(waiting);
    expect(line()).not.toContain(companion.line.message);
    expect(hint()).toBeDisabled();
  }
  const silent = { ...companion, line: null };
  change({
    companion: silent,
    table: {
      shape: 'board',
      near: playSeat('white', 'avery', { deciding: true }),
      others: [chosen, deciding, fourth].map((seat) =>
        playSeat(seat.side, seat.plainName)
      ),
    },
    boardTip: { ...tip, message: 'Follow clubs.' },
  });
  flush();
  expect(line()).toContain('Follow clubs.');
  expect(hint()).toBeEnabled();
  change({ companion: silent, boardTip: { ...tip, message: 'Pass right.' } });
  flush();
  expect(line()).toContain('Pass right.');
  change({ companion: silent, table: table(accepted) });
  flush();
  expect(line()).toContain(waiting);
  expect(line()).not.toContain(tip.message);
  expect(hint()).toBeDisabled();
});

test('a rotated table checks the viewer, and private setup is a separate decision', () => {
  for (const privateSetup of [false, true]) {
    const table = {
      shape: 'rail',
      near: playSeat('black', 'Bot', { choosing: true }),
      others: [{ ...accepted, privateSetup }],
    } as const;
    mountFrame(() => frameProps({ table, companion }), 1440, 'vs-bot');
    expect(line()).toContain(privateSetup ? companion.line.message : waiting);
    cleanup();
  }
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
