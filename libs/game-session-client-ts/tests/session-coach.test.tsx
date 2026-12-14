import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@libs/game-session-client-ts/game-frame-empty';
import { cleanup, screen } from '@solidjs/testing-library';
import { frameProps, mountFrame, record } from './frame-fixture';

afterEach(cleanup);

const game = {
  goal: 'Reach the hill first.',
  ruleReminder: 'Leave everyone a path to the hill.',
};
const coach = {
  line: { message: 'Try the left path.' },
  canHint: true,
  onHint: () => undefined,
};
const line = () => screen.getByTestId('coach-line').textContent;

test('a new mode can coach without analysis or a move record', () => {
  mountFrame(() => frameProps({ ...game, record: null }), 390, 'vs-bot');
  expect(line()).toContain(game.goal);
});

test('human play and spectators have no coach even when a hint is available', () => {
  for (const viewerSide of ['white', null] as const) {
    mountFrame(() =>
      frameProps({ ...game, viewerSide, coach, record: record(['A']) })
    );
    expect(screen.queryByTestId('coach-line')).toBeNull();
    expect(document.querySelector('[data-game-slot="coach"]')).toBeNull();
    expect(screen.queryByText(game.ruleReminder)).toBeNull();
    cleanup();
  }
});

test('private bot guidance replaces the public reminder', () => {
  mountFrame(() => frameProps({ ...game, coach }), 390, 'vs-bot');
  expect(line()).toContain(coach.line.message);
  expect(screen.getAllByTestId('coach-line')).toHaveLength(1);
});

test('draw decisions keep both actions without coach dialogue', () => {
  mountFrame(() =>
    frameProps({ ...game, play: { ...FRAME_NO_PLAY, canAnswerDraw: true } })
  );
  expect(screen.queryByTestId('coach-line')).toBeNull();
  expect(screen.getByTestId('game-session-agree')).toBeVisible();
  expect(screen.getByTestId('game-session-reject')).toBeVisible();
});

test('bot games without analysis still offer guidance', () => {
  mountFrame(() => frameProps({ record: null }), 390, 'vs-bot');
  expect(line()).toContain('Select a move');
});

test('board workspaces reserve coaching for bot games at either width', () => {
  const props = () =>
    frameProps({ ...game, playfield: 'board-and-rack', record: record(['A']) });
  for (const width of [390, 1440] as const) {
    mountFrame(props, width, 'vs-human');
    expect(screen.queryByTestId('coach-line')).toBeNull();
    cleanup();
    mountFrame(props, width, 'vs-bot');
    expect(line()).toContain(game.ruleReminder);
    cleanup();
  }
});
