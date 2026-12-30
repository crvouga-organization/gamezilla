import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { KvProvider } from '@platform/kv-client/solid';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import {
  AudioPlaybackProvider,
  SoundsPreferenceProvider,
} from '@platform/sounds-client/contexts';
import { createInMemoryAudioPlaybackPort } from '@platform/sounds-shared/in-memory-audio-playback-port';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { SurfaceStackProvider } from '@platform/ui-client/surface-stack';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import type { GameClientPresentation } from '@product/game-menu-client/game-client';
import { GameCuePortProvider } from '@product/turn-game-client/game-cue-port';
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
