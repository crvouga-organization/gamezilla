import { describe, expect, onTestFinished, test } from 'bun:test';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SurfaceStackProvider } from '@platform/ui-client/surface-stack';
import {
  actionSlots,
  useCommandSpace,
} from '@product/game-ui-client/game-action-bar';
import { Playfield, PlaySession } from '@product/game-ui-client/game-activity';
import { GameBoardStage } from '@product/game-ui-client/game-board-stage';
import { FixedGameSession } from '@product/game-ui-client/game-session-layout';
import { fireEvent, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush, Show } from 'solid-js';
import { mustQuery, renderUi } from './render';

function stage(
  overrides: Partial<Parameters<typeof FixedGameSession>[0]> = {}
): () => JSX.Element {
  return () => (
    <SurfaceStackProvider>
      <FixedGameSession
        actions={<button type="button">{'Resign'}</button>}
        {...overrides}
      >
        {(information) => (
          <GameBoardStage information={information} players={<p>Players</p>}>
            <div data-testid="board" />
          </GameBoardStage>
        )}
      </FixedGameSession>
    </SurfaceStackProvider>
  );
}

const layout = () => mustQuery('[data-component="GameSessionLayout"]');

function liveStage(
  synchronizedWithPaint = true,
  content = stage({ activity: 'play' }),
  partMs = 0
) {
  const { clock, timers } = createHarnessClock();
  const requested = new Map<number, (time: number) => void>();
  let requests = 0;
  let spentMs = 0;
  const frame: FramePort = {
    synchronizedWithPaint,
    monotonicNow: () => {
      spentMs += partMs;
      return spentMs;
    },
    request: (callback) => {
      requests += 1;
      requested.set(requests, callback);
      return requests;
    },
    cancel: (request) => {
      requested.delete(request);
    },
  };
  const mounted = renderUi(() => (
    <ClockProvider clock={clock} timers={timers} frame={frame}>
      {content()}
    </ClockProvider>
  ));
  return {
    clock,
    pending: () => requested.size > 0,
    paint: () => {
      const due = [...requested.values()];
      requested.clear();
      for (const run of due) run(clock.now());
    },
    dispose: mounted.unmount,
  };
}

test('a match can start private preparation before the public position mounts', () => {
  const [preparing, setPreparing] = createSignal(true);
  const view = liveStage(true, () => (
    <SurfaceStackProvider>
      <PlaySession
        task="preparation"
        commands={<button type="button">Menu</button>}
      >
        <Playfield
          source="match"
          players={null}
          participants={2}
          preparation={
            <Show when={preparing()}>
              <p data-testid="setup">Prepare</p>
            </Show>
          }
        >
          <p data-testid="board">Position</p>
        </Playfield>
      </PlaySession>
    </SurfaceStackProvider>
  ));
  const setup = screen.getByTestId('setup');
  expect(screen.queryByTestId('board')).toBeNull();
  view.paint();
  view.clock.advance(0);
  flush();
  expect(screen.getByTestId('setup')).toBe(setup);
  expect(screen.queryByTestId('board')).toBeNull();
  setPreparing(false);
  flush();
  expect(screen.queryByTestId('setup')).toBeNull();
  expect(screen.getByTestId('board')).toBeDefined();
});

test('a crowded table is marked before its board and player rail arrive', () => {
  const view = liveStage(true, () => (
    <SurfaceStackProvider>
      <PlaySession
        task="play"
        mode="vs-bot"
        phase="active"
        canFlip={false}
        companion={null}
        seats={4}
        commands={<button type="button">Resign</button>}
      >
        <p data-testid="board">Position</p>
      </PlaySession>
    </SurfaceStackProvider>
  ));
  expect(screen.queryByTestId('board')).toBeNull();
  expect(
    screen.getByTestId('game-session-content').getAttribute('data-seats-3plus')
  ).toBe('true');
  view.dispose();
});

test('a page without a frame port still plans commands for its viewport before the stage is measured', () => {
  Object.defineProperty(document.documentElement, 'clientWidth', {
    configurable: true,
    value: 390,
  });
  onTestFinished(() => {
    Reflect.deleteProperty(document.documentElement, 'clientWidth');
  });
  const Capacity = () => {
    const space = useCommandSpace();
    return <p data-testid="capacity">{space.capacity()}</p>;
  };
  renderUi(
    () => (
      <SurfaceStackProvider>
        <FixedGameSession actions={<Capacity />}>
          {() => <div />}
        </FixedGameSession>
      </SurfaceStackProvider>
    ),
    { width: 390, height: 844 }
  );
  expect(screen.getByTestId('capacity')).toHaveTextContent(
    String(actionSlots(390))
  );
});

describe('GameSessionLayout first paint', () => {
  test('a timer-based frame source does not defer the initial position', () => {
    const view = liveStage(false);
    expect(view.pending()).toBe(false);
    expect(screen.getByTestId('board')).toBeDefined();
  });

  test('results and dismissal are available before the final position paints', () => {
    const view = liveStage(
      true,
      stage({ activity: 'match', sheet: <p>You win</p> })
    );
    expect(screen.getByTestId('game-result-close')).toBeDefined();
    expect(screen.queryByTestId('board')).toBeNull();
    view.paint();
    view.clock.advance(0);
    flush();
    expect(screen.getByTestId('board')).toBeDefined();
  });

  test('live controls come with the first paint, before the board', () => {
    const view = liveStage(true, stage({ activity: 'play' }), 9);
    const nextPaint = () => {
      view.paint();
      view.clock.advance(0);
      flush();
    };
    const area = mustQuery('[data-game-slot="stage"]');
    expect(screen.queryByRole('button', { name: 'Resign' })).toBeNull();
    nextPaint();
    expect(screen.getByRole('button', { name: 'Resign' })).toBeDefined();
    expect(area).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByTestId('board')).toBeNull();
    nextPaint();
    nextPaint();
    expect(area).not.toHaveAttribute('aria-busy');
    expect(area.contains(screen.getByTestId('board'))).toBe(true);
  });

  test('closing a live stage cancels a pending paint or its scheduled work', () => {
    const first = liveStage();
    expect(first.pending()).toBe(true);
    first.dispose();
    expect(first.pending()).toBe(false);
    const second = liveStage();
    second.paint();
    expect(second.clock.pendingOneShotCount()).toBeGreaterThan(0);
    second.dispose();
    expect(second.clock.pendingOneShotCount()).toBe(0);
  });
});

describe('GameSessionLayout fixed stage', () => {
  test('notices float in the alerts stack, outside the session entirely', () => {
    renderUi(stage({ notices: <p data-testid="offline">{'Offline'}</p> }));
    const notices = mustQuery('[data-component="GameSessionNotices"]');
    expect(notices.contains(screen.getByTestId('offline'))).toBe(true);
    expect(layout().contains(notices)).toBe(false);
    expect(
      [...layout().children].map((child) =>
        child.getAttribute('data-game-slot')
      )
    ).toEqual(['stage', 'controls']);
  });

  test('without notices there is no layer, and nothing else moves', () => {
    renderUi(stage());
    expect(
      document.querySelector('[data-component="GameSessionNotices"]')
    ).toBeNull();
    expect(
      [...layout().children].map((child) =>
        child.getAttribute('data-game-slot')
      )
    ).toEqual(['stage', 'controls']);
  });

  test('the line of moves is there before anything fills it, and the status band only once there is a status', () => {
    renderUi(stage());
    expect(
      document.querySelector('[data-component="GameStageStatus"]')
    ).toBeNull();
    expect(mustQuery('[data-game-slot="history"]')).toBeTruthy();
  });

  test('a status gives the stage its band', () => {
    renderUi(stage({ status: <p data-testid="status">{'Your move'}</p> }));
    expect(
      mustQuery('[data-component="GameStageStatus"]').contains(
        screen.getByTestId('status')
      )
    ).toBe(true);
  });
});

describe('GameSessionLayout fixed stage outcome', () => {
  test('the outcome is a dialog with the commands in it, while the bar keeps its own commands mounted and inert', () => {
    renderUi(() => (
      <SurfaceStackProvider>
        <FixedGameSession
          primaryAction={<button type="button">{'Rematch'}</button>}
          actions={<button type="button">{'Resign'}</button>}
          sheet={<p data-testid="outcome">{'You win'}</p>}
        >
          {(information) => (
            <GameBoardStage information={information} players={<p>Players</p>}>
              <div data-testid="board" />
            </GameBoardStage>
          )}
        </FixedGameSession>
      </SurfaceStackProvider>
    ));
    const dialog = screen.getByRole('dialog', { name: 'Game over' });
    expect(dialog.contains(screen.getByTestId('outcome'))).toBe(true);
    expect(
      dialog.contains(screen.getByRole('button', { name: 'Rematch' }))
    ).toBe(true);
    expect(
      dialog.contains(screen.getByRole('button', { name: 'Resign' }))
    ).toBe(true);
    expect(dialog.closest('[data-game-slot="stage"]')).toBeNull();
    const controls = mustQuery('[data-game-slot="controls"]');
    const barButtons = [...controls.querySelectorAll('button')];
    expect(barButtons.map((button) => button.textContent)).toEqual([
      'Rematch',
      'Resign',
    ]);
    expect(controls).toHaveAttribute('inert');
    expect(controls).toHaveAttribute('aria-hidden', 'true');
    fireEvent.click(screen.getByTestId('game-result-close'));
    expect(screen.queryByRole('dialog', { name: 'Game over' })).toBeNull();
    expect(controls).not.toHaveAttribute('inert');
    expect(controls).not.toHaveAttribute('aria-hidden');
    expect([...controls.querySelectorAll('button')]).toEqual(barButtons);
    expect(
      controls.contains(screen.getByRole('button', { name: 'Resign' }))
    ).toBe(true);
    fireEvent.click(screen.getByTestId('game-show-result'));
    expect(screen.getByRole('dialog', { name: 'Game over' })).toBeTruthy();
    expect(controls).toHaveAttribute('inert');
    expect(controls).toHaveAttribute('aria-hidden', 'true');
    expect([...controls.querySelectorAll('button')]).toEqual(barButtons);
  });
});

test('controlsCovered keeps the stage controls mounted while making them inert', () => {
  const [covered, setCovered] = createSignal(false);
  renderUi(() => (
    <SurfaceStackProvider>
      <FixedGameSession
        controlsCovered={covered()}
        actions={<button type="button">{'Restart'}</button>}
      >
        {(information) => (
          <GameBoardStage information={information}>
            <div data-testid="board" />
          </GameBoardStage>
        )}
      </FixedGameSession>
    </SurfaceStackProvider>
  ));
  const controls = mustQuery('[data-game-slot="controls"]');
  const button = controls.querySelector('button');
  expect(button?.textContent).toBe('Restart');
  expect(controls).not.toHaveAttribute('inert');
  setCovered(true);
  flush();
  expect(controls).toHaveAttribute('inert');
  expect(controls).toHaveAttribute('aria-hidden', 'true');
  expect(controls.querySelector('button')).toBe(button);
});

describe('GameSessionLayout fixed stage moves and notices', () => {
  test('the line of moves leads to all of them', () => {
    let pressed = 0;
    renderUi(
      stage({
        history: <p>{'1. e4'}</p>,
        allMoves: {
          label: 'All moves',
          testId: 'all-moves',
          onPress: () => {
            pressed += 1;
          },
        },
      })
    );
    const link = screen.getByTestId('all-moves');
    expect(link.closest('[data-component="GameStageStrip"]')).not.toBeNull();
    fireEvent.click(link);
    expect(pressed).toBe(1);
  });

  test('a notice that comes and goes changes only its own layer', () => {
    const [offline, setOffline] = createSignal(false);
    renderUi(
      stage({
        notices: (
          <Show when={offline()}>
            <p>{'Offline'}</p>
          </Show>
        ),
      })
    );
    const before = mustQuery('[data-game-board-stage]');
    setOffline(true);
    flush();
    expect(mustQuery('[data-game-board-stage]')).toBe(before);
    expect(
      document.querySelector('[data-component="GameSessionNotices"]')
    ).not.toBeNull();
    setOffline(false);
    flush();
    expect(
      document.querySelector('[data-component="GameSessionNotices"]')
    ).toBeNull();
  });
});
