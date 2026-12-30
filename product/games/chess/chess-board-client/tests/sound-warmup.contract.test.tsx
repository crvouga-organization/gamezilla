import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AudioPlaybackProvider } from '@platform/sounds-client/contexts';
import type { AudioPlaybackPort } from '@platform/sounds-shared/ports';
import { chessBoardSoundNameForUrl } from '@platform/sounds-shared/sound-evidence';
import { flush as settle } from 'solid-js';
import { createChessBoardSounds } from '../src/chess-board-sounds';
import { noopAudio } from './board-fixture';

function interruptedWarmup() {
  const base = noopAudio();
  const waiting: { source: string; resolve: () => void }[] = [];
  const plays: string[] = [];
  const pauses: string[] = [];
  const port: AudioPlaybackPort = {
    ...base,
    createPlayer(source) {
      let current = source;
      const name = () => chessBoardSoundNameForUrl(current) ?? String(current);
      return {
        ...base.createPlayer(source),
        replace(next) {
          current = next;
        },
        seekTo: () =>
          new Promise<void>((resolve) =>
            waiting.push({ source: name(), resolve })
          ),
        play: () => {
          plays.push(name());
        },
        pause: () => {
          pauses.push(name());
        },
      };
    },
  };
  return { port, waiting, plays, pauses };
}
function scope(port: AudioPlaybackPort) {
  let player: ReturnType<typeof createChessBoardSounds> | undefined;
  function Probe() {
    player = createChessBoardSounds(() => true);
    return null;
  }
  const mounted = renderWithI18n(() => (
    <AudioPlaybackProvider value={port}>
      <Probe />
    </AudioPlaybackProvider>
  ));
  if (player === undefined) throw new Error('Sound probe did not mount');
  return { player, close: mounted.unmount };
}
async function flush() {
  for (let i = 0; i < 8; i++) await Promise.resolve();
}

test('closing the warming board cannot pause a second board already playing the same sound', async () => {
  // regression: chessboard-warmup-ownership
  const audio = interruptedWarmup();
  const first = scope(audio.port);
  const second = scope(audio.port);
  second.player.playMove();
  expect(audio.waiting.map((w) => w.source)).toEqual(['move', 'move']);
  audio.waiting[1]?.resolve();
  await flush();
  expect(audio.plays).toEqual(['move']);
  first.close();
  audio.waiting[0]?.resolve();
  await flush();
  expect(audio.pauses).toEqual([]);
  second.close();
});

function stagedBoard() {
  const base = noopAudio();
  const counts = { created: 0, removed: 0 };
  const port: AudioPlaybackPort = {
    ...base,
    createPlayer(source) {
      counts.created += 1;
      return {
        ...base.createPlayer(source),
        remove: () => {
          counts.removed += 1;
        },
      };
    },
  };
  const { clock, timers } = createHarnessClock();
  let painted: ((at: number) => void) | null = null;
  const frame: FramePort = {
    synchronizedWithPaint: true,
    request: (run) => {
      painted = run;
      return 1;
    },
    cancel: () => {
      painted = null;
    },
  };
  let player: ReturnType<typeof createChessBoardSounds> | undefined;
  function Probe() {
    player = createChessBoardSounds(() => true);
    return null;
  }
  const mounted = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers} frame={frame}>
      <AudioPlaybackProvider value={port}>
        <Probe />
      </AudioPlaybackProvider>
    </ClockProvider>
  ));
  if (player === undefined) throw new Error('Sound probe did not mount');
  return {
    counts,
    player,
    close: mounted.unmount,
    paint: (): void => {
      const run = painted;
      painted = null;
      run?.(0);
      clock.advance(0);
      settle();
    },
  };
}

// regression: chess-board-mount-creates-every-sound-player
test('the board loads its sounds after it has painted, and gives them back when it closes', () => {
  const board = stagedBoard();
  expect(board.counts.created).toBe(0);
  for (let paints = 0; paints < 3; paints += 1) {
    expect(board.counts.created).toBe(0);
    board.paint();
  }
  expect(board.counts.created).toBe(9);
  board.close();
  expect(board.counts.removed).toBe(9);
});

test('a move before the sounds have loaded loads them once and is heard', () => {
  const board = stagedBoard();
  board.player.playMove();
  expect(board.counts.created).toBe(9);
  for (let paints = 0; paints < 4; paints += 1) board.paint();
  expect(board.counts.created).toBe(9);
  board.close();
  expect(board.counts.removed).toBe(9);
});

test('a board closed before it painted never loads a sound', () => {
  const board = stagedBoard();
  board.close();
  for (let paints = 0; paints < 4; paints += 1) board.paint();
  expect(board.counts).toEqual({ created: 0, removed: 0 });
});
