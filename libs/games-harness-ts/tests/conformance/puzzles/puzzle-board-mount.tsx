import type {
  PuzzleBoardMarks,
  PuzzleBoardProps,
} from '@libs/game-puzzle-client-ts/puzzle-client';
import type { TurnHarnessGame } from '@libs/game-session-harness-ts/harness-game';
import { setupI18n } from '@lingui/core';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { I18nProvider } from '@pkgs/lingui-solid-client-ts/runtime';
import {
  AudioPlaybackProvider,
  SoundsPreferenceProvider,
} from '@pkgs/sounds-client-ts/solid';
import { createInMemoryAudioPlaybackPort } from '@pkgs/sounds-shared-ts/in-memory-audio-playback-port';
import {
  type ThemeLayout,
  ThemeProvider,
} from '@pkgs/ui-root-client-ts/theme-context';
import type { SolidDomDriver } from '@pkgs/ui-testing-solid-dom-client-ts/solid-dom-driver';
import { createSolidDomDriver } from '@pkgs/ui-testing-solid-dom-client-ts/solid-dom-driver';

export const PUZZLE_BOARD = 'conformance-puzzle-board';
export const UNMARKED: PuzzleBoardMarks = {
  wrong: null,
  hint: null,
  solution: null,
};

export type MountedBoardProps = Partial<PuzzleBoardProps> & {
  readonly position: string;
};

function hasPreload(
  value: object
): value is { readonly preload: () => Promise<void> | void } {
  return 'preload' in value && typeof value.preload === 'function';
}

export async function puzzleBoardDriver(
  game: TurnHarnessGame,
  props: MountedBoardProps,
  played: string[],
  layout?: ThemeLayout
): Promise<SolidDomDriver> {
  const part = game.client.puzzles;
  if (part === undefined) throw new Error(`${game.label} has no puzzle board`);
  if (hasPreload(part.Board)) await part.Board.preload();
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
