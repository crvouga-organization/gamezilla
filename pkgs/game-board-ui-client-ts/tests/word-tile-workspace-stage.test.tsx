import { afterEach, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ClockProvider, type FramePort } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { WordTileWorkspace } from '@pkgs/game-board-ui-client-ts/word-tile-workbench';
import { cleanup, render } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

test('WordTileWorkspace and WordTileBoard CSS register non-inherited layout properties and contain enlarged board layout', () => {
  const propertiesCss = readFileSync(
    join(
      import.meta.dirname,
      '../src/word-tile-workbench/word-tile-workspace-properties.module.css'
    ),
    'utf8'
  );
  expect(propertiesCss).toMatch(
    /@property\s+--word-tile-room\s*\{[^}]*inherits:\s*false;/s
  );
  const boardCss = readFileSync(
    join(
      import.meta.dirname,
      '../src/word-tile-board/word-tile-board.module.css'
    ),
    'utf8'
  );
  expect(boardCss).toMatch(
    /@property\s+--word-tile-gutter-y\s*\{[^}]*inherits:\s*false;/s
  );
  expect(boardCss).toMatch(
    /\.viewport\[data-enlarged="true"\]\s*\{[^}]*contain:\s*layout size style;/s
  );
  expect(boardCss).toMatch(
    /\.board\[data-enlarged="true"\]\s*\{[^}]*contain:\s*layout style;/s
  );
});

test('fixed WordTileWorkspace defers mounting its board until after the first paint when synchronized with paint', () => {
  const harness = createHarnessClock();
  const callbacks = new Map<number, (at: number) => void>();
  let nextId = 0;
  let beforePostPaintCalls = 0;
  const frame: FramePort = {
    synchronizedWithPaint: true,
    request: (cb) => {
      nextId += 1;
      callbacks.set(nextId, cb);
      return nextId;
    },
    cancel: (id) => {
      callbacks.delete(id);
    },
    beforePostPaint: () => {
      beforePostPaintCalls += 1;
    },
  };
  const view = render(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers} frame={frame}>
      <div data-game-fixed="true">
        <div data-board-workspace="true">
          <div data-game-board="" data-testid="board-region">
            <div data-game-board-content="" data-testid="board-content">
              <WordTileWorkspace
                task="match"
                board={<div data-testid="staged-board-slot" />}
                rack={<div data-testid="rack-slot" />}
                actions={<div data-testid="actions-slot" />}
                feedback={<div data-testid="feedback-slot" />}
              />
            </div>
          </div>
        </div>
      </div>
    </ClockProvider>
  ));

  expect(view.queryByTestId('staged-board-slot')).toBeNull();
  for (const cb of [...callbacks.values()]) cb(0);
  callbacks.clear();
  harness.clock.advance(0);
  flush();

  expect(beforePostPaintCalls).toBe(1);
  expect(view.getByTestId('staged-board-slot')).toBeTruthy();
});

test('scrollable WordTileWorkspace mounts its board before paint without waiting for afterPaint', () => {
  const harness = createHarnessClock();
  const frame: FramePort = {
    synchronizedWithPaint: true,
    request: () => 1,
    cancel: () => undefined,
  };
  const view = render(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers} frame={frame}>
      <WordTileWorkspace
        task="match"
        board={<div data-testid="scrollable-board-slot" />}
        rack={<div data-testid="rack-slot" />}
        actions={<div data-testid="actions-slot" />}
        feedback={<div data-testid="feedback-slot" />}
      />
    </ClockProvider>
  ));
  expect(view.getByTestId('scrollable-board-slot')).toBeTruthy();
});
