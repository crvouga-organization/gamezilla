import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { AudioPlaybackProvider } from '@platform/sounds-client/solid';
import type { AudioPlaybackPort } from '@platform/sounds-shared/ports';
import { chessBoardSoundNameForUrl } from '@platform/sounds-shared/sound-evidence';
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
