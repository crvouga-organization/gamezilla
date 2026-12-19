import { expect } from 'bun:test';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { ClipboardProvider } from '@pkgs/device-client-ts/solid';
import { KvProvider } from '@pkgs/kv-root-client-ts/solid';
import { AudioPlaybackProvider } from '@pkgs/sounds-client-ts/solid';
import { createInMemoryAudioPlaybackPort } from '@pkgs/sounds-shared-ts/in-memory-audio-playback-port';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { chessSavedKv } from '../src/chess-saved-preferences.example';
import { ChessStudy } from '../src/chess-study';
import { type StudyBook, useStudyBook } from '../src/study-book';
import { START, tactics } from '../src/study-lines';
import { type StudyState, useStudySession } from '../src/study-session';

export async function session(kv = chessSavedKv({}), practice = true) {
  const { clock, timers } = createHarnessClock();
  let solved = 0;
  let state: StudyState | undefined;
  let book: StudyBook | undefined;
  function Probe() {
    const line = tactics()[0];
    if (!line) throw new Error('missing fork');
    book = useStudyBook();
    state = useStudySession(
      {
        line: {
          ...line,
          onSolved: () => {
            solved += 1;
          },
        },
        practice,
      },
      book
    );
    return null;
  }
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <KvProvider value={kv}>
        <Probe />
      </KvProvider>
    </ClockProvider>
  ));
  await waitFor(() => expect(book?.ready()).toBe(true));
  function current() {
    if (!state || !book) throw new Error('no study');
    return { s: state, book };
  }
  const { s, book: library } = current();
  return {
    s,
    book: library,
    clock,
    solvedCount: () => solved,
    close: view.unmount,
    move: (uci: string) => {
      s.attempt(uci);
      flush();
    },
  };
}

export function studyView(
  kv: ReturnType<typeof chessSavedKv>,
  writeText: (text: string) => Promise<void> = () => Promise.resolve(),
  viewport = { width: 390, height: 844 },
  onExit: () => void = () => {}
) {
  const { clock, timers } = createHarnessClock();
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <KvProvider value={kv}>
        <TaskContext scope="task" viewport={viewport}>
          <AudioPlaybackProvider value={createInMemoryAudioPlaybackPort()}>
            <ClipboardProvider value={{ writeText }}>
              <ChessStudy position={START} onExit={onExit} />
            </ClipboardProvider>
          </AudioPlaybackProvider>
        </TaskContext>
      </KvProvider>
    </ClockProvider>
  ));
  return { ...view, clock };
}
