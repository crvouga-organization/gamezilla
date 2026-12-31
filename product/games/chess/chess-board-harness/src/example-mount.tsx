import { setupI18n } from '@lingui/core';
import { ClockProvider } from '@platform/clock-client/solid';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { AudioPlaybackProvider } from '@platform/sounds-client/contexts';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { BoardScenario } from '@product/chess-board-client/testing';
import { renderBoardExample } from '@product/chess-board-client/testing/host';
import type { BoardArrow, Move } from '@product/chess-board-core-shared/types';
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
