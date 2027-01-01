import { describe, expect, test } from 'bun:test';
import { ConnectFourBoard } from '@product/connect-four-client/connect-four-board';
import { connectFourGameClient } from '@product/connect-four-client/connect-four-game-client';
import {
  animateDrops,
  confirmDrop,
  connectFourSettings,
  markLastDisc,
} from '@product/connect-four-client/connect-four-preferences';
import {
  encodeConnectFour,
  replayConnectFour,
} from '@product/connect-four-shared/connect-four';
import { DEFAULT_CONFIG } from '@product/connect-four-shared/connect-four-config';
import { replaySteps } from '@product/connect-four-shared/connect-four-variants';
import { assertGameSettings } from '@product/game-menu-client/game-settings';
import { createSignal, flush } from 'solid-js';
import type { SavedPreferences } from '../src/connect-four-device.example';
import { renderOnDevice, settled } from './render';

const MID_GAME = encodeConnectFour(replayConnectFour([3, 3, 2]));
const ROOMIER = encodeConnectFour(replayConnectFour([3, 3, 2, 4]));

function board(
  saved: SavedPreferences,
  options: {
    position?: string;
    interactive?: boolean;
    popMode?: boolean;
    suggested?: string;
  } = {}
) {
  const drops: number[] = [];
  const [position, setPosition] = createSignal(options.position ?? MID_GAME);
  const view = renderOnDevice(saved, () => (
    <ConnectFourBoard
      position={position()}
      interactive={options.interactive ?? true}
      popMode={options.popMode}
      suggested={options.suggested}
      testId="board"
      onDrop={(column) => drops.push(column)}
    />
  ));
  return { ...view, drops, setPosition };
}

function click(element: HTMLElement): void {
  element.click();
}

function column(view: { getByTestId: (id: string) => HTMLElement }, n: number) {
  return view.getByTestId(`board-column-${n}`);
}

function prompt(view: { getByTestId: (id: string) => HTMLElement }) {
  return view.getByTestId('board-prompt').textContent;
}

describe("Connect Four's game client", () => {
  test('is defined with settings the platform accepts', () => {
    expect(() =>
      assertGameSettings('connect-four', connectFourSettings)
    ).not.toThrow();
    expect(connectFourGameClient.id).toBe('connect-four');
    expect(connectFourSettings.rows.map((row) => row.key)).toEqual([
      'gameplay',
      'board',
    ]);
  });

  test('keeps each preference under its own name on the device, with today’s behaviour as default', () => {
    expect(String(confirmDrop.storageKey)).toBe(
      'ui.prefs/game-connect-four-confirm-drop'
    );
    expect(String(markLastDisc.storageKey)).toBe(
      'ui.prefs/game-connect-four-mark-last-disc'
    );
    expect(String(animateDrops.storageKey)).toBe(
      'ui.prefs/game-connect-four-animate-drops'
    );
    expect(
      [confirmDrop, markLastDisc, animateDrops].map((p) => p.default)
    ).toEqual([false, true, true]);
  });
});

function press(button: HTMLElement, options: KeyboardEventInit) {
  return button.dispatchEvent(
    new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      ...options,
    })
  );
}

test('a number focuses its column without choosing or committing a move on any width', async () => {
  for (const [position, number] of [
    [MID_GAME, 7],
    ['c4:2:c81:3,4,4,3,5,2,6,5', 8],
    ['c4:2:c91:2,0,3,0,4,0,5,0', 9],
  ] as const) {
    const view = board({ confirmDrop: true }, { position });
    await settled();
    expect(view.getByTestId('board')).toHaveAttribute('data-numbered', 'true');
    expect(view.getByTestId('board')).toHaveAccessibleDescription(
      `Select a column twice to drop 1–${number} or Left/Right to choose · Enter or Space twice to confirm`
    );
    const first = column(view, 1);
    const last = column(view, number);
    first.focus();
    press(first, { key: String(number) });
    expect(last).toHaveFocus();
    expect(last.querySelector('[data-column-number]')?.textContent).toBe(
      String(number)
    );
    expect(last.getAttribute('aria-keyshortcuts')?.split(' ')).toContain(
      String(number)
    );
    expect(last).toHaveAttribute('data-previewed', 'true');
    expect(view.drops).toEqual([]);
    click(last);
    flush();
    expect(prompt(view)).toBe(`Select column ${number} again to drop`);
    expect(view.drops).toEqual([]);
    click(last);
    expect(view.drops).toEqual([number - 1]);
    view.unmount();
  }
});

test('modified, composing and out-of-range numbers leave the keyboard destination alone', async () => {
  const view = board({});
  await settled();
  const first = column(view, 1);
  first.focus();
  for (const init of [
    { key: '0' },
    { key: '8' },
    { key: '9' },
    { key: '2', ctrlKey: true },
    { key: '3', altKey: true },
    { key: '4', metaKey: true },
    { key: '5', shiftKey: true },
    { key: '6', isComposing: true },
  ]) {
    expect(press(first, init)).toBe(true);
    expect(first).toHaveFocus();
  }
  expect(view.drops).toEqual([]);
  view.unmount();
});

test('a finished rack names the last column only when its marker is enabled', async () => {
  const position = encodeConnectFour(replayConnectFour([0, 1, 0, 1, 0, 1, 0]));
  for (const markLastDisc of [true, false]) {
    const view = board({ markLastDisc }, { position, interactive: false });
    await settled();
    const rack = view.getByTestId('board');
    const caption = view.getByTestId('board-rack-caption');
    const expected = markLastDisc
      ? 'Last move · Column 1'
      : 'Discs on board · 7';
    expect(caption.textContent).toBe(expected);
    expect(rack).toHaveAccessibleDescription(
      `${expected}. 1–7 or Left/Right to inspect columns`
    );
    column(view, 1).focus();
    press(column(view, 1), { key: '7' });
    expect(column(view, 7)).toHaveFocus();
    expect(view.drops).toEqual([]);
    view.setPosition(MID_GAME);
    await settled();
    expect(view.getByTestId('board-rack-caption').textContent).toBe(
      markLastDisc ? 'Last move · Column 3' : 'Discs on board · 3'
    );
    view.unmount();
  }
});

for (const popMode of [false, true]) {
  const action = popMode ? 'pop' : 'drop';
  test('a suggested ' + action + ' still needs two selections', async () => {
    const view = board(
      { confirmDrop: true },
      { position: 'c4:2:p71:0,1', popMode, suggested: '0' }
    );
    try {
      await settled();
      const suggestion = column(view, 1);
      const caption = view.getByTestId('board-rack-caption');
      expect(suggestion).toHaveAccessibleName(
        /^Suggested move\. Choose column 1/
      );
      expect(suggestion).toHaveAttribute('data-previewed', 'true');
      expect(caption).toHaveTextContent('Select twice to ' + action);
      expect(view.getByTestId('board-keyboard-help')).toHaveTextContent(
        'Enter twice'
      );
      click(suggestion);
      flush();
      expect(view.drops).toEqual([]);
      expect(prompt(view)).toBe('Select column 1 again to ' + action);
      click(suggestion);
      flush();
      expect(view.drops).toEqual([0]);
      expect(caption).toHaveTextContent('Select twice to ' + action);
    } finally {
      view.unmount();
    }
  });
}

test('Pop Out names the chosen action and never marks a disc that left the rack', async () => {
  const rules = { ...DEFAULT_CONFIG, mode: 'pop-out' as const };
  const drops = [
    { kind: 'drop', column: 0 },
    { kind: 'drop', column: 1 },
  ] as const;
  const position = encodeConnectFour(replaySteps(rules, drops));
  const playing = board({ confirmDrop: true }, { position, popMode: true });
  await settled();
  const caption = playing.getByTestId('board-rack-caption');
  expect(caption).toHaveTextContent('Select twice to pop');
  click(column(playing, 1));
  flush();
  expect(caption).toHaveTextContent('Select 1 again to pop');
  expect(playing.getByTestId('board-keyboard-help')).toHaveTextContent(
    'Enter to pop from 1'
  );
  expect(playing.getByTestId('board')).toHaveAccessibleDescription(
    /Select column 1 again to pop Enter or Space to confirm/
  );
  expect(playing.drops).toEqual([]);
  playing.unmount();
  const popped = replaySteps(rules, [...drops, { kind: 'pop', column: 0 }]);
  const watching = board(
    {},
    { position: encodeConnectFour(popped), interactive: false }
  );
  await settled();
  expect(watching.getByTestId('board-rack-caption')).toHaveTextContent(
    'Discs on board · 1'
  );
  watching.unmount();
});

test('numbers inspect a full column and a spectator board without offering a drop', async () => {
  const position = encodeConnectFour(replayConnectFour([1, 1, 1, 1, 1, 1]));
  for (const interactive of [true, false]) {
    const view = board({}, { position, interactive });
    await settled();
    const first = column(view, 1);
    const second = column(view, 2);
    first.focus();
    press(first, { key: '2' });
    expect(second).toHaveFocus();
    expect(second.getAttribute('aria-keyshortcuts')).not.toContain('Enter');
    expect(second).toHaveAttribute('aria-disabled', 'true');
    expect(second).toHaveAttribute('data-previewed', 'false');
    click(second);
    expect(view.drops).toEqual([]);
    view.unmount();
  }
});

describe('confirm before dropping', () => {
  test('is off by default: one selection drops the disc at once', async () => {
    const view = board({});
    await settled();
    click(column(view, 5));
    expect(view.drops).toEqual([4]);
    expect(prompt(view)).toBe('Pick a column to drop your disc');
    expect(view.getByTestId('board')).toHaveAccessibleDescription(
      'Pick a column to drop your disc 1–7 or Left/Right to choose · Enter or Space drops'
    );
    view.unmount();
  });

  test('on: the first selection only chooses the column, the second drops', async () => {
    const view = board({ confirmDrop: true });
    await settled();
    expect(prompt(view)).toBe('Select a column twice to drop');
    click(column(view, 5));
    flush();
    expect(view.drops).toEqual([]);
    expect(view.getByTestId('board').getAttribute('data-preview-cell')).toBe(
      '4'
    );
    expect(column(view, 5).getAttribute('data-previewed')).toBe('true');
    expect(prompt(view)).toBe('Select column 5 again to drop');
    expect(column(view, 5).getAttribute('aria-label')).toBe(
      'Drop in column 5 to confirm, 0 of 6 occupied'
    );
    click(column(view, 5));
    flush();
    expect(view.drops).toEqual([4]);
    view.unmount();
  });

  test('on: choosing another column moves the choice instead of dropping', async () => {
    const view = board({ confirmDrop: true });
    await settled();
    click(column(view, 5));
    flush();
    click(column(view, 2));
    flush();
    expect(view.drops).toEqual([]);
    expect(column(view, 2).getAttribute('data-previewed')).toBe('true');
    expect(column(view, 5).getAttribute('data-previewed')).toBe('false');
    expect(view.getByTestId('board-rack-caption')).toHaveTextContent(
      'Select 2 again to drop'
    );
    click(column(view, 2));
    flush();
    expect(view.drops).toEqual([1]);
    view.unmount();
  });
});

describe('confirm before dropping, as the position changes', () => {
  test('on: a choice is forgotten once the position moves on', async () => {
    const view = board({ confirmDrop: true });
    await settled();
    click(column(view, 5));
    flush();
    view.setPosition(ROOMIER);
    flush();
    expect(column(view, 5).getAttribute('data-previewed')).toBe('false');
    click(column(view, 5));
    flush();
    expect(view.drops).toEqual([]);
    view.unmount();
  });

  test('on: a board that is not the viewer’s to play takes no choice', async () => {
    const view = board({ confirmDrop: true }, { interactive: false });
    await settled();
    click(column(view, 5));
    flush();
    expect(view.drops).toEqual([]);
    expect(prompt(view)).toBe(' ');
    view.unmount();
  });
});

describe('what the board shows the eye before a drop', () => {
  const notice = (view: { getByTestId: (id: string) => HTMLElement }) =>
    view.getByTestId('board-prompt').getAttribute('data-notice');

  test('the confirmation row stays in place while choosing and confirming a column', async () => {
    const view = board({ confirmDrop: true });
    await settled();
    expect(notice(view)).toBe('true');
    const guide = view.getByTestId('board-rack-caption');
    expect(guide).toHaveTextContent('Select twice to drop');
    click(column(view, 5));
    flush();
    expect(notice(view)).toBe('true');
    expect(guide).toHaveTextContent('Select 5 again to drop');
    expect(view.getByTestId('board-keyboard-help')).toHaveTextContent(
      'Enter to drop in 5'
    );
    expect(view.getByTestId('board')).toHaveAccessibleDescription(
      'Select column 5 again to drop Enter or Space to confirm. Choose another column to change your selection.'
    );
    expect(prompt(view)).toBe('Select column 5 again to drop');
    click(column(view, 5));
    flush();
    expect(view.drops).toEqual([4]);
    expect(notice(view)).toBe('true');
    expect(guide).toHaveTextContent('Select twice to drop');
    expect(view.getByTestId('board')).toHaveAccessibleDescription(
      /Enter or Space twice to confirm/
    );
    view.unmount();
  });

  test('without confirming, no notice covers the rack', async () => {
    const view = board({});
    await settled();
    click(column(view, 5));
    flush();
    expect(notice(view)).toBe('false');
    view.unmount();
  });

  test('the board marks the columns that can take a disc, on the mover’s turn only', async () => {
    const markers = (view: { getByTestId: (id: string) => HTMLElement }) =>
      view.getByTestId('board').getAttribute('data-drop-markers');
    const playing = board({});
    await settled();
    expect(markers(playing)).toBe('true');
    playing.unmount();
    const waiting = board({}, { interactive: false });
    await settled();
    expect(markers(waiting)).toBeNull();
    waiting.unmount();
  });
});

test('a simultaneous pop identifies both lines without calling an opposing disc a winner', async () => {
  const before = 'c4:2:p71:2,0,0,1,1,4,3,3,3,5,2,6';
  const view = board({}, { position: before + ',p3', interactive: false });
  try {
    await settled();
    const otherLine = () =>
      view.container.querySelectorAll('[data-other-line]');
    expect(otherLine()).toHaveLength(4);
    for (const index of [3, 4, 5, 6]) {
      const cell = view.getByTestId(`board-cell-${index}`);
      expect(cell).toHaveAttribute('data-other-line', 'true');
      expect(cell).toHaveAttribute('data-winning', 'false');
    }
    expect(view.getByTestId('board-cell-3')).toHaveAttribute(
      'data-last',
      'true'
    );
    expect(
      view.container.querySelectorAll('[data-winning="true"]')
    ).toHaveLength(4);
    expect(column(view, 4)).toHaveAccessibleDescription(
      /row 2: Red circle, winning disc/
    );
    expect(column(view, 4)).toHaveAccessibleDescription(
      /row 1: Yellow diamond, other completed line/
    );
    expect(column(view, 7)).not.toHaveAccessibleDescription(/winning disc/);
    view.setPosition(before);
    flush();
    expect(otherLine()).toHaveLength(0);
    expect(column(view, 7)).not.toHaveAccessibleDescription(
      /other completed line/
    );
    view.setPosition('c4:2:p71:3,0,4,1,6,2,4,3,p3');
    flush();
    expect(otherLine()).toHaveLength(0);
    expect(view.getByTestId('board-cell-3')).toHaveAttribute(
      'data-winning',
      'true'
    );
  } finally {
    view.unmount();
  }
});

describe('marking the last disc played', () => {
  test('is on by default and rings the newest disc', async () => {
    const view = board({});
    await settled();
    const last = view.container.querySelectorAll('[data-last="true"]');
    expect(last).toHaveLength(1);
    expect(last[0]?.getAttribute('data-cell')).toBe('2');
    view.unmount();
  });

  test('off: no disc is marked', async () => {
    const view = board({ markLastDisc: false });
    await settled();
    expect(view.container.querySelectorAll('[data-last="true"]')).toHaveLength(
      0
    );
    view.unmount();
  });
});

describe('animating dropping discs', () => {
  test('is on by default: a disc dropped after the board is shown falls into place', async () => {
    const view = board({});
    await settled();
    view.setPosition(ROOMIER);
    flush();
    expect(
      view.container.querySelectorAll('[data-arrived][data-last="true"]')
    ).toHaveLength(1);
    view.unmount();
  });

  test('off: the disc appears in place with nothing to animate', async () => {
    const view = board({ animateDrops: false });
    await settled();
    view.setPosition(ROOMIER);
    flush();
    expect(view.container.querySelectorAll('[data-arrived]')).toHaveLength(0);
    expect(view.container.querySelectorAll('[data-last="true"]')).toHaveLength(
      1
    );
    view.unmount();
  });
});
