import { setupI18n } from '@lingui/core';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import {
  AudioPlaybackProvider,
  SoundsPreferenceProvider,
} from '@platform/sounds-client/contexts';
import { createInMemoryAudioPlaybackPort } from '@platform/sounds-shared/in-memory-audio-playback-port';
import {
  type ThemeLayout,
  ThemeProvider,
} from '@platform/ui-client/theme-context';
import type { SolidDomDriver } from '@platform/ui-testing-solid-dom-client/solid-dom-driver';
import { createSolidDomDriver } from '@platform/ui-testing-solid-dom-client/solid-dom-driver';
import type {
  PuzzleBoardMarks,
  PuzzleBoardProps,
} from '@product/game-puzzle-client/puzzle-feed-client';
import type { TurnHarnessGame } from '@product/game-session-harness/harness-game';

export const PUZZLE_BOARD = 'conformance-puzzle-board';
export const UNMARKED: PuzzleBoardMarks = {
  wrong: null,
  hint: null,
  solution: null,
};

export type MountedBoardProps = Partial<PuzzleBoardProps> & {
  readonly position: string;
};

export async function puzzleBoardDriver(
  game: TurnHarnessGame,
  props: MountedBoardProps,
  played: string[],
  layout?: ThemeLayout
): Promise<SolidDomDriver> {
  const part = game.client.puzzleFeed;
  if (part === undefined) throw new Error(`${game.label} has no puzzle board`);
  if ('preload' in part.Board && typeof part.Board.preload === 'function')
    await part.Board.preload();
  const time = createHarnessClock();
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  return createSolidDomDriver({
    clock: time.clock,
    pump: async () => {
      time.clock.advance(1);
      await Promise.resolve();
    },
    harness: {
      createRoot: () => () => (
        <I18nProvider i18n={i18n}>
          <ClockProvider clock={time.clock} timers={time.timers}>
            <ThemeProvider {...(layout && { fixedLayout: layout })}>
              <AudioPlaybackProvider value={createInMemoryAudioPlaybackPort()}>
                <SoundsPreferenceProvider>
                  <part.Board
                    testId={PUZZLE_BOARD}
                    orientation="white"
                    interactive
                    sound={false}
                    setup={null}
                    hand={null}
                    committed={[]}
                    commitment={null}
                    syncKey={0}
                    mode="play"
                    progression="jump"
                    marks={UNMARKED}
                    suggestions={[]}
                    onAction={(action) => played.push(action)}
                    {...props}
                  />
                </SoundsPreferenceProvider>
              </AudioPlaybackProvider>
            </ThemeProvider>
          </ClockProvider>
        </I18nProvider>
      ),
    },
  });
}
