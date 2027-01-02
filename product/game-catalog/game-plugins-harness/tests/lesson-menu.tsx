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
import type { ClassroomProgress } from '@product/how-to-play-client/classroom';
import { GameHowToPlayView } from '@product/how-to-play-client/tour';
import { GameCuePortProvider } from '@product/turn-game-client/game-cue-port';
import { createSignal } from 'solid-js';

type LessonMenuProps = {
  game: GameClientRegistration;
  time: ClockContextValue;
  viewport: MountMenuOptions['viewport'];
  speaker: SpeakingAvatarSpeaker | undefined;
  kv: KvImplInMemory;
  progress: ClassroomProgress | undefined;
  audio: ReturnType<typeof createInMemoryAudioPlaybackPort>;
  onCue: ((cue: GameCue) => void) | undefined;
  activeId: string | undefined;
  onOpen: (id: string | undefined) => void;
  i18n: ReturnType<typeof setupI18n>;
};

function LessonMenu(props: LessonMenuProps) {
  const time = props.time;
  const lesson = props.game.lesson;
  if (lesson === undefined) throw new Error(`${props.game.id} has no lesson`);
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
                    <GameHowToPlayView
                      gameId={props.game.id}
                      speaker={props.speaker}
                      progress={props.progress}
                      cues={
                        props.game.puzzlePacks?.cues ??
                        props.game.presentation?.cues
                      }
                      title={props.game.title}
                      summary={props.game.caption}
                      lesson={lesson}
                      onCue={(cue) => props.onCue?.(cue)}
                      activeId={props.activeId}
                      onOpen={(id) => props.onOpen(id)}
                      onSyllabus={() => props.onOpen(undefined)}
                      onDone={() => props.onOpen(undefined)}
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
        const [activeId, setActiveId] = createSignal<string | undefined>(
          undefined
        );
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
            activeId={activeId()}
            onOpen={setActiveId}
            i18n={i18n}
          />
        );
      },
    },
  });
}
