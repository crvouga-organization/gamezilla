import type { GameClientRegistration } from '@libs/game-menu-client-ts/game-client';
import { GameHomeScreenView } from '@libs/game-menu-client-ts/game-home-screen-view';
import type { GameMenuPlace } from '@libs/game-menu-client-ts/game-menu-places';
import { GAME_CLIENT_DEFINITIONS } from '@libs/games-client-ts/game-plugins.client';
import type { ClassroomProgress } from '@libs/how-to-play-client-ts/classroom';
import { setupI18n } from '@lingui/core';
import {
  type ClockContextValue,
  ClockProvider,
} from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { KvProvider } from '@pkgs/kv-root-client-ts/solid';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import { I18nProvider } from '@pkgs/lingui-solid-client-ts/runtime';
import {
  AudioPlaybackProvider,
  SoundsPreferenceProvider,
} from '@pkgs/sounds-client-ts/solid';
import { createInMemoryAudioPlaybackPort } from '@pkgs/sounds-shared-ts/in-memory-audio-playback-port';
import { GameCuePortProvider } from '@pkgs/turn-game-client-ts/game-cue-port';
import type { GameCue } from '@pkgs/turn-game-shared-ts/game-cue';
import type { SpeakingAvatarSpeaker } from '@pkgs/ui-root-client-ts/speaking-avatar';
import { SurfaceStackProvider } from '@pkgs/ui-root-client-ts/surface-stack';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { createSolidDomDriver } from '@pkgs/ui-testing-solid-dom-client-ts/solid-dom-driver';
import { createSignal } from 'solid-js';

await Promise.all(
  GAME_CLIENT_DEFINITIONS.flatMap((game) =>
    game.lesson === undefined ? [] : [game.lesson.load()]
  )
);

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
  return (
    <I18nProvider i18n={props.i18n}>
      <ClockProvider {...props.time}>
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
                        props.game.puzzleContent?.cues ??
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
