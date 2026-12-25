import type { GameClientPresentation } from '@libs/game-menu-client-ts/game-client';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { KvProvider } from '@pkgs/kv-root-client-ts/solid';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import {
  AudioPlaybackProvider,
  SoundsPreferenceProvider,
} from '@pkgs/sounds-client-ts/solid';
import { createInMemoryAudioPlaybackPort } from '@pkgs/sounds-shared-ts/in-memory-audio-playback-port';
import { GameCuePortProvider } from '@pkgs/turn-game-client-ts/game-cue-port';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { SurfaceStackProvider } from '@pkgs/ui-root-client-ts/surface-stack';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
import type { JSX } from '@solidjs/web';
import { flush, Loading } from 'solid-js';

const MOST_WAITS = 2_000;
const PHONE = { width: 390, height: 844 };

function BoardRoom(props: { children: JSX.Element }): JSX.Element {
  const { clock, timers } = createHarnessClock();
  return (
    <ClockProvider clock={clock} timers={timers}>
      <ThemeProvider fixedLayout={PHONE}>
        <SurfaceStackProvider>
          <AudioPlaybackProvider value={createInMemoryAudioPlaybackPort()}>
            <KvProvider value={new KvImplInMemory()}>
              <SoundsPreferenceProvider>
                <GameCuePortProvider port={{ play: () => undefined }}>
                  <IdProvider createId={() => 'id'} random={() => 0.5}>
                    <TaskContext scope="task" viewport={PHONE}>
                      <Loading fallback={null}>{props.children}</Loading>
                    </TaskContext>
                  </IdProvider>
                </GameCuePortProvider>
              </SoundsPreferenceProvider>
            </KvProvider>
          </AudioPlaybackProvider>
        </SurfaceStackProvider>
      </ThemeProvider>
    </ClockProvider>
  );
}

type ShownTurn = {
  readonly position: string;
  readonly side: GameSide;
  readonly hand: string | null;
};

export async function showBoard(
  { Board }: GameClientPresentation,
  turn: ShownTurn
) {
  const view = renderWithI18n(() => (
    <BoardRoom>
      <Board
        position={turn.position}
        orientation={turn.side}
        livePlayer={turn.side}
        interactive
        sound={false}
        syncKey={0}
        testId="hinted"
        setup={null}
        hand={turn.hand}
        committed={[]}
        commitment={null}
        onAction={() => undefined}
      />
    </BoardRoom>
  ));
  const cells = () =>
    [...view.container.querySelectorAll('[data-companion-cell]')].map(
      (cell) => cell.getAttribute('data-companion-cell') ?? ''
    );
  for (let wait = 0; cells().length === 0 && wait < MOST_WAITS; wait++) {
    await new Promise<void>((resolve) => setImmediate(resolve));
    flush();
  }
  return { cells: cells(), close: view.unmount };
}
