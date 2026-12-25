import { afterEach, expect, test } from 'bun:test';
import { setupI18n } from '@lingui/core';
import {
  ClockProvider,
  type ClockProviderProps,
  type FramePort,
} from '@pkgs/clock-client-ts/solid';
import { I18nProvider } from '@pkgs/lingui-solid-client-ts/runtime';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { cleanup, render, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { FixedGameSession } from '../src/game-session-layout/fixed-game-session';

afterEach(cleanup);

test('FixedGameSession stages puzzle board mounts after controls paint and invokes beforePostPaint', () => {
  const timeouts = new Map<unknown, () => void>();
  let nextTimerId = 0;
  const clock: ClockProviderProps['clock'] = { now: () => 0 };
  const timers: ClockProviderProps['timers'] = {
    setTimeout: (fn) => {
      nextTimerId += 1;
      timeouts.set(nextTimerId, fn);
      return nextTimerId;
    },
    clearTimeout: (handle) => {
      timeouts.delete(handle);
    },
    setInterval: () => 0,
    clearInterval: () => {},
  };
  const callbacks = new Map<number, (at: number) => void>();
  let nextId = 0;
  let beforePostPaint = 0;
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
      beforePostPaint += 1;
    },
  };
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });

  render(() => (
    <I18nProvider i18n={i18n}>
      <ClockProvider clock={clock} timers={timers} frame={frame}>
        <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
          <FixedGameSession
            activity="puzzle"
            actions={<button type="button">Undo</button>}
          >
            {() => <div data-testid="puzzle-board">Board</div>}
          </FixedGameSession>
        </ThemeProvider>
      </ClockProvider>
    </I18nProvider>
  ));

  expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy();
  expect(screen.queryByTestId('puzzle-board')).toBeNull();

  const queued = [...callbacks.values()];
  callbacks.clear();
  for (const cb of queued) cb(0);
  const due = [...timeouts.values()];
  timeouts.clear();
  for (const fn of due) fn();
  flush();

  expect(beforePostPaint).toBe(1);
  expect(screen.getByTestId('puzzle-board')).toBeTruthy();
});
