import { expect, mock, test } from 'bun:test';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  SpaceLauncher,
  type SpaceLauncherMode,
} from '@product/space-ui-client/space-launcher';
import { SpaceSessionStatusProvider } from '@product/space-ui-client/space-shell';
import { fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderUi } from './render';
import { GUEST, HOST_CAN } from './space-test-fixtures';

const MODES: readonly SpaceLauncherMode[] = [
  {
    key: 'multiplayer',
    group: 'play',
    subject: 'matchmaking',
    title: 'Find a match',
    testId: 'space-mode-multiplayer',
  },
  {
    key: 'vs-bot',
    group: 'play',
    subject: 'automation',
    title: 'Play a bot',
    testId: 'space-mode-vs-bot',
  },
  {
    key: 'puzzle',
    group: 'puzzles',
    subject: 'puzzle',
    title: 'Puzzle Feed',
    testId: 'space-mode-puzzle',
  },
  {
    key: 'history',
    group: 'support',
    subject: 'history',
    title: 'History and stats',
    testId: 'space-mode-history',
  },
];

test('after room navigation paints, each mode works immediately on the first frame', () => {
  const { clock, timers } = createHarnessClock();
  const waiting = new Set<(time: number) => void>();
  const frame: FramePort = {
    synchronizedWithPaint: true,
    request: (callback) => waiting.add(callback).size,
    cancel: () => waiting.clear(),
  };
  const choose = mock();
  renderUi(() => (
    <ClockProvider clock={clock} timers={timers} frame={frame}>
      <SpaceLauncher
        controlsPainted
        can={HOST_CAN}
        hostName="bob"
        modes={MODES}
        onChoose={choose}
      />
    </ClockProvider>
  ));
  const mode = screen.getByTestId('space-mode-vs-bot');
  fireEvent.click(mode);
  expect(choose).toHaveBeenCalledWith('vs-bot');
  for (const paint of waiting) paint(clock.now());
  clock.advance(0);
  flush();
  expect(screen.getByTestId('space-mode-vs-bot')).toBe(mode);
});

function modesWithCaption(
  caption: string | undefined
): readonly SpaceLauncherMode[] {
  return MODES.map((mode) =>
    mode.key === 'multiplayer' ? { ...mode, caption } : mode
  );
}

test('the host sees grouped Play, Puzzles, and More sections and can choose any mode', () => {
  const onChoose = mock();
  renderUi(() => (
    <SpaceLauncher
      controlsPainted
      can={HOST_CAN}
      hostName="bob"
      modes={MODES}
      onChoose={onChoose}
    />
  ));
  expect(screen.getByRole('heading', { name: 'Play' })).toBeDefined();
  expect(screen.getByRole('heading', { name: 'Puzzles' })).toBeDefined();
  expect(screen.getByRole('heading', { name: 'More' })).toBeDefined();
  for (const mode of MODES) {
    const tile = screen.getByTestId(mode.testId ?? '');
    expect(tile.getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(tile);
  }
  expect(onChoose.mock.calls).toEqual([
    ['multiplayer'],
    ['vs-bot'],
    ['puzzle'],
    ['history'],
  ]);
});

test('a guest sees read-only mode tiles and is told the host is choosing a mode', () => {
  const view = renderUi(() => (
    <SpaceLauncher
      controlsPainted
      can={GUEST}
      hostName=""
      testIds={{ status: 'status' }}
      modes={MODES}
    />
  ));
  expect(screen.getByTestId('status').textContent).toBe(
    'The host is choosing a mode'
  );
  expect(view.container.textContent).not.toMatch(/suggest/i);
  expect(
    screen.getByTestId('space-mode-vs-bot').getAttribute('aria-disabled')
  ).toBe('true');
});

test('mode tiles keep their DOM nodes when mode descriptions update', () => {
  const [caption, setCaption] = createSignal<string | undefined>(undefined);
  renderUi(() => (
    <SpaceLauncher
      controlsPainted
      can={HOST_CAN}
      hostName="bob"
      modes={modesWithCaption(caption())}
    />
  ));
  const before = screen.getByTestId('space-mode-multiplayer');
  setCaption('3 searching');
  flush();
  const after = screen.getByTestId('space-mode-multiplayer');
  expect(after).toBe(before);
  expect(after.textContent).toContain('3 searching');
});

test('host launcher does not mount a hint paragraph while paused that disappears on connect', () => {
  const [paused, setPaused] = createSignal(true);
  const { container } = renderUi(() => (
    <SpaceSessionStatusProvider
      content={null}
      readOnly={paused()}
      paused={paused()}
    >
      <SpaceLauncher
        controlsPainted
        can={HOST_CAN}
        hostName="bob"
        modes={MODES}
      />
    </SpaceSessionStatusProvider>
  ));
  const statusSection = container.querySelector(
    '[data-component="SpaceLauncher"] > section'
  );
  expect(statusSection?.querySelector('p')).toBeNull();
  setPaused(false);
  flush();
  expect(statusSection?.querySelector('p')).toBeNull();
});

// regression: space-quick-actions-push-games-on-connect
test('nothing is inserted above the modes when the room connects', () => {
  const [connecting, setConnecting] = createSignal(true);
  const { container } = renderUi(() => (
    <SpaceSessionStatusProvider
      content={null}
      readOnly={connecting()}
      paused={connecting()}
    >
      <SpaceLauncher
        controlsPainted
        can={HOST_CAN}
        hostName="bob"
        modes={MODES.map((mode) =>
          mode.key === 'puzzle'
            ? { ...mode, caption: connecting() ? undefined : 'Rated puzzles' }
            : mode
        )}
      />
    </SpaceSessionStatusProvider>
  ));
  const first = screen.getByTestId('space-mode-multiplayer');
  const above = (): readonly string[] =>
    Array.from(container.querySelectorAll('*'))
      .filter(
        (node) =>
          !node.contains(first) &&
          Boolean(
            node.compareDocumentPosition(first) &
              Node.DOCUMENT_POSITION_FOLLOWING
          )
      )
      .map((node) => node.tagName);
  const before = above();
  setConnecting(false);
  flush();
  expect(screen.getByTestId('space-mode-multiplayer')).toBe(first);
  expect(above()).toEqual(before);
  expect(screen.getByTestId('space-mode-puzzle').textContent).toContain(
    'Rated puzzles'
  );
});

test('guest launcher updates hint paragraph when reconnecting', () => {
  const [paused, setPaused] = createSignal(true);
  const { container } = renderUi(() => (
    <SpaceSessionStatusProvider
      content={null}
      readOnly={paused()}
      paused={paused()}
    >
      <SpaceLauncher controlsPainted can={GUEST} hostName="bob" modes={MODES} />
    </SpaceSessionStatusProvider>
  ));
  const initialHint = container.querySelector(
    '[data-component="SpaceLauncher"] > section p'
  );
  const initialSpinner = initialHint?.querySelector(
    '[data-component="Spinner"]'
  );
  expect(initialHint?.textContent).toContain(
    'Mode choices will update when the space reconnects.'
  );
  expect(initialSpinner).not.toBeNull();

  setPaused(false);
  flush();

  const nextHint = container.querySelector(
    '[data-component="SpaceLauncher"] > section p'
  );
  const nextSpinner = nextHint?.querySelector('[data-component="Spinner"]');
  expect(nextHint?.textContent).toContain("You'll join as soon as it starts.");
  expect(nextHint).not.toBe(initialHint);
  expect(nextSpinner).not.toBeNull();
  expect(nextSpinner).not.toBe(initialSpinner);
});
