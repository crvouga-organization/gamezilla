import { describe, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AudioPlaybackProvider } from '@platform/sounds-client/contexts';
import type { AudioPlaybackPort } from '@platform/sounds-shared/ports';
import { CHESS_BOARD_EVENTS } from '@platform/sounds-shared/sound-evidence';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { createSignal, flush, Show } from 'solid-js';
import { ChessBoard } from '../src/chess-board';

import { noopAudio } from './board-fixture';

function countingAudio() {
  const base = noopAudio();
  const counts = { created: 0, removed: 0 };
  const port: AudioPlaybackPort = {
    ...base,
    createPlayer(source) {
      counts.created += 1;
      const player = base.createPlayer(source);
      return {
        ...player,
        remove: () => {
          counts.removed += 1;
        },
      };
    },
  };
  return { port, counts };
}

describe('board sounds', () => {
  test('every board on a screen shares one bank of players', () => {
    const { clock, timers } = createHarnessClock();
    const audio = countingAudio();
    const [first, setFirst] = createSignal(true);
    const [second, setSecond] = createSignal(true);
    const [third, setThird] = createSignal(true);
    const result = renderWithI18n(() => (
      <ClockProvider clock={clock} timers={timers}>
        <ThemeProvider>
          <AudioPlaybackProvider value={audio.port}>
            <Show when={first()}>
              <ChessBoard size={160} dataSet={{ testid: 'a' }} />
            </Show>
            <Show when={second()}>
              <ChessBoard size={160} dataSet={{ testid: 'b' }} />
            </Show>
            <Show when={third()}>
              <ChessBoard size={160} dataSet={{ testid: 'c' }} />
            </Show>
          </AudioPlaybackProvider>
        </ThemeProvider>
      </ClockProvider>
    ));
    const bankSize = Object.keys(CHESS_BOARD_EVENTS).length;
    expect(audio.counts).toEqual({ created: bankSize, removed: 0 });
    setFirst(false);
    setSecond(false);
    flush();
    expect(audio.counts).toEqual({ created: bankSize, removed: 0 });
    setThird(false);
    flush();
    expect(audio.counts).toEqual({ created: bankSize, removed: bankSize });
    setFirst(true);
    flush();
    expect(audio.counts).toEqual({ created: bankSize * 2, removed: bankSize });
    result.unmount();
    expect(audio.counts).toEqual({
      created: bankSize * 2,
      removed: bankSize * 2,
    });
  });
});
