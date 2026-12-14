import { setupI18n } from '@lingui/core';
import type { BoardArrow, Move } from '@pkgs/chess-board-core-shared-ts/types';
import { BoardScenario } from '@pkgs/chess-board-root-client-ts/testing';
import { renderBoardExample } from '@pkgs/chess-board-root-client-ts/testing/host';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import { I18nProvider } from '@pkgs/lingui-solid-client-ts/runtime';
import { AudioPlaybackProvider } from '@pkgs/sounds-client-ts/solid';
import type { ExampleConfig } from './example-config';
import type { RecordingAudio } from './recording-audio';
import type { RecordingMotion } from './recording-motion';

export function mountExample(args: {
  root: HTMLElement;
  session: Session;
  config: () => ExampleConfig;
  audio: RecordingAudio;
  motion: RecordingMotion;
  onMove: (move: Move) => void;
  onUserArrowsChange: (arrows: readonly BoardArrow[]) => void;
}) {
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  return renderBoardExample(
    () => (
      <I18nProvider i18n={i18n}>
        <ClockProvider
          clock={args.session.ports.clock}
          timers={args.session.ports.timers}
        >
          <AudioPlaybackProvider value={args.audio.port}>
            <BoardScenario
              kind="simulation"
              motion={args.motion.env}
              config={args.config}
              onMove={args.onMove}
              onUserArrowsChange={args.onUserArrowsChange}
            />
          </AudioPlaybackProvider>
        </ClockProvider>
      </I18nProvider>
    ),
    args.root
  );
}
