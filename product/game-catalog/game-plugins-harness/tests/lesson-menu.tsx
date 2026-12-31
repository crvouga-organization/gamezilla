import { setupI18n } from '@lingui/core';
import {
  type ClockContextValue,
  ClockProvider,
} from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { KvProvider } from '@platform/kv-client/solid';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import {
  AudioPlaybackProvider,
  SoundsPreferenceProvider,
} from '@platform/sounds-client/contexts';
import { createInMemoryAudioPlaybackPort } from '@platform/sounds-shared/in-memory-audio-playback-port';
import type { GameCue } from '@platform/turn-game-shared/game-cue';
import type { SpeakingAvatarSpeaker } from '@platform/ui-client/speaking-avatar';
import { SurfaceStackProvider } from '@platform/ui-client/surface-stack';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { createSolidDomDriver } from '@platform/ui-testing-solid-dom-client/solid-dom-driver';
import type { GameClientRegistration } from '@product/game-menu-client/game-client';
import { GameHomeScreenView } from '@product/game-menu-client/game-home-screen-view';
import type { GameMenuPlace } from '@product/game-menu-client/game-menu-places';
import type { ClassroomProgress } from '@product/how-to-play-client/classroom';
import { GameCuePortProvider } from '@product/turn-game-client/game-cue-port';
import { createSignal } from 'solid-js';

function LessonMenu(props: {
  game: GameClientRegistration;
  time: ClockContextValue;
  viewport: MountMenuOptions['viewport'];
  speaker: SpeakingAvatarSpeaker | undefined;
  kv: KvImplInMemory;
  progress: ClassroomProgress | undefined;
  audio: ReturnType<typeof createInMemoryAudioPlaybackPort>;
  onCue: ((cue: GameCue) => void) | undefined;
  place: GameMenuPlace;
  onOpen: (place: GameMenuPlace) => void;
  i18n: ReturnType<typeof setupI18n>;
}) {
  const time = props.time;
  return (
    <I18nProvider i18n={props.i18n}>
      <ClockProvider clock={time.clock} timers={time.timers} frame={time.frame}>
        <ThemeProvider
          fixedLayout={
            props.viewport ?? {
              width: props.game.family === 'light-cycles' ? 390 : 1440,
              height: 900,
            }
          }
        >
          <SurfaceStackProvider>
            <AudioPlaybackProvider value={props.audio}>
              <KvProvider value={props.kv}>
                <SoundsPreferenceProvider>
                  <GameCuePortProvider
                    port={{ play: (cue) => props.onCue?.(cue) }}
                  >
                    <GameHomeScreenView
                      gameId={props.game.id}
                      speaker={props.speaker}
                      progress={props.progress}
                      cues={
                        props.game.puzzlePacks?.cues ??
                        props.game.presentation?.cues
                      }
                      title={props.game.title}
                      subtitle={props.game.caption}
                      choices={[]}
                      onChoose={() => {
                        throw new Error('Unexpected shared game screen');
                      }}
                      lesson={props.game.lesson}
                      place={props.place}
                      onOpen={props.onOpen}
                    />
                  </GameCuePortProvider>
                </SoundsPreferenceProvider>
              </KvProvider>
            </AudioPlaybackProvider>
          </SurfaceStackProvider>
        </ThemeProvider>
      </ClockProvider>
    </I18nProvider>
  );
}

type MountMenuOptions = {
  readonly afterPaint?: boolean;
  readonly viewport?: { width: number; height: number };
  readonly speaker?: SpeakingAvatarSpeaker | undefined;
  readonly kv?: KvImplInMemory | undefined;
  readonly progress?: ClassroomProgress | undefined;
  readonly audio?:
    | ReturnType<typeof createInMemoryAudioPlaybackPort>
    | undefined;
  readonly onCue?: ((cue: GameCue) => void) | undefined;
};

function waitForDeferredBoard() {
  return new Promise<void>((resolve) => setImmediate(resolve));
}

export function mountMenu(
  game: GameClientRegistration,
  options: MountMenuOptions = {}
) {
  const kv = options.kv ?? new KvImplInMemory();
  const audio = options.audio ?? createInMemoryAudioPlaybackPort();
  const { clock, timers } = createHarnessClock();
  const time: ClockContextValue = {
    clock,
    timers,
    frame: options.afterPaint
      ? {
          synchronizedWithPaint: true,
          request: (draw) =>
            Number(timers.setTimeout(() => draw(clock.now()), 1)),
          cancel: timers.clearTimeout,
        }
      : undefined,
  };
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  return createSolidDomDriver({
    clock,
    pump: async () => {
      clock.advance(10);
      await waitForDeferredBoard();
    },
    harness: {
      createRoot: () => () => {
        const [place, setPlace] = createSignal<GameMenuPlace>({
          screen: 'home',
        });
        return (
          <LessonMenu
            game={game}
            time={time}
            viewport={options.viewport}
            speaker={options.speaker}
            kv={kv}
            progress={options.progress}
            audio={audio}
            onCue={options.onCue}
            place={place()}
            onOpen={setPlace}
            i18n={i18n}
          />
        );
      },
    },
  });
}
