import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import {
  type ClockContextValue,
  ClockProvider,
} from '@platform/clock-client/solid';
import { CompanionVoiceProvider } from '@platform/ui-client/companion-voice';
import { SpeakingAvatar } from '@platform/ui-client/speaking-avatar';
import { SurfaceStackProvider } from '@platform/ui-client/surface-stack';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createEffect, flush } from 'solid-js';
import { PlaySession } from '../src/game-activity';
import { GameBoardSurface } from '../src/game-session-layout/fixed-game-session';

afterEach(cleanup);

type Scheduled = {
  readonly id: number;
  readonly due: number;
  readonly run: () => void;
};

function createTestTime(): {
  readonly value: ClockContextValue;
  readonly advance: (ms: number) => void;
} {
  let now = 0;
  let nextId = 1;
  const tasks = new Map<number, Scheduled>();
  const clock: ClockContextValue['clock'] = { now: () => now };
  const timers: ClockContextValue['timers'] = {
    setTimeout: (callback, ms) => {
      const id = nextId++;
      tasks.set(id, { id, due: now + ms, run: callback });
      return id;
    },
    clearTimeout: (handle) => {
      tasks.delete(Number(handle));
    },
    setInterval: () => {
      throw new Error('Unexpected setInterval in companion visibility test');
    },
    clearInterval: () => undefined,
  };
  const advance = (ms: number): void => {
    const target = now + ms;
    for (let step = 0; step < 100; step += 1) {
      let next: Scheduled | undefined;
      for (const task of tasks.values()) {
        if (task.due <= target && (!next || task.due < next.due)) next = task;
      }
      if (!next) break;
      tasks.delete(next.id);
      now = next.due;
      next.run();
    }
    now = target;
    flush();
  };
  return { value: { clock, timers }, advance };
}

// regression: board-first-result-companion-speaks-while-hidden
test('a board-first result keeps the hidden dialog companion silent until Show result opens it, and silences it on close', async () => {
  const time = createTestTime();
  const lines: { text: string; enabled: boolean }[] = [];

  renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 1280, height: 900 }}>
      <ClockProvider clock={time.value.clock} timers={time.value.timers}>
        <CompanionVoiceProvider
          createDialogue={() => (query) => ({ text: `Line:${query.concept}` })}
          value={(args) => {
            createEffect(args, (line) => {
              lines.push(line);
            });
            return {
              isLoading: () => false,
              isSpeaking: () => args().enabled,
            };
          }}
        >
          <SurfaceStackProvider>
            <PlaySession
              task="result"
              boardFirst
              phase="completed"
              companion={<div>You won</div>}
              outcome={
                <SpeakingAvatar
                  message="Nice win."
                  prompt={{
                    scope: 'bot',
                    key: 'game-1:result',
                    query: { concept: 'gameEnded', outcome: 'win' },
                  }}
                />
              }
              next={<button type="button">Play again</button>}
              commands={<button type="button">Done</button>}
            >
              <GameBoardSurface>
                <div>Board</div>
              </GameBoardSurface>
            </PlaySession>
          </SurfaceStackProvider>
        </CompanionVoiceProvider>
      </ClockProvider>
    </ThemeProvider>
  ));

  const advance = async (ms: number) => {
    flush();
    await Promise.resolve();
    flush();
    time.advance(ms);
  };
  const speaking = () => lines.at(-1)?.enabled === true;

  await advance(1500);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(speaking()).toBe(false);

  fireEvent.click(screen.getByTestId('game-show-result'));
  await advance(1000);
  expect(screen.getByRole('dialog', { name: 'Game over' })).toBeInTheDocument();
  expect(speaking()).toBe(true);
  expect(
    document.querySelectorAll(
      '[data-component="SpeakingAvatar"][data-speaking="true"]'
    )
  ).toHaveLength(1);

  fireEvent.click(screen.getByTestId('game-result-close'));
  await advance(20);
  expect(speaking()).toBe(false);
});
