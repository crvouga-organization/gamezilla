import { expect } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ClipboardProvider } from '@platform/device-client/solid';
import { KvProvider } from '@platform/kv-client/solid';
import { AudioPlaybackProvider } from '@platform/sounds-client/contexts';
import { createInMemoryAudioPlaybackPort } from '@platform/sounds-shared/in-memory-audio-playback-port';
import type {
  GameStudyProps,
  PracticeLine,
} from '@platform/turn-game-shared/game-presentation';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import {
  type StudyBook,
  useStudyBook,
} from '@product/chess-study-client/study-book';
import { START, tactics } from '@product/chess-study-client/study-lines';
import {
  type StudyState,
  useStudySession,
} from '@product/chess-study-client/study-session';
import { fireEvent, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { chessSavedKv } from '../src/chess-saved-preferences.example';
import { ChessStudy } from '../src/chess-study';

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

type StudyTool = 'Analysis' | 'Import/export' | 'Train';

function ReplayBack() {
  const router = useRouter();
  return (
    <Action purpose="alternative" run={router.back} label="Back to replay" />
  );
}

export function studyView(
  kv: ReturnType<typeof chessSavedKv>,
  writeText: (text: string) => Promise<void> = () => Promise.resolve(),
  viewport = { width: 390, height: 844 },
  study: Partial<GameStudyProps> & {
    review?: PracticeLine;
    back?: () => void;
  } = {}
) {
  const { clock, timers } = createHarnessClock();
  const destination = study.back && {
    back: study.back,
    canGoBack: () => true,
    push: study.back,
    replace: study.back,
  };
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <KvProvider value={kv}>
        <TaskContext scope="task" viewport={viewport} destination={destination}>
          {destination && <ReplayBack />}
          <AudioPlaybackProvider value={createInMemoryAudioPlaybackPort()}>
            <ClipboardProvider value={{ writeText }}>
              <IdProvider random={() => 0.5} createId={() => 'practice'}>
                <ChessStudy
                  review={study.review}
                  position={study.position ?? START}
                  exercises={study.exercises}
                  onExit={study.onExit ?? (() => undefined)}
                />
              </IdProvider>
            </ClipboardProvider>
          </AudioPlaybackProvider>
        </TaskContext>
      </KvProvider>
    </ClockProvider>
  ));
  const tab = (name: StudyTool) => {
    view.getByRole('tab', { name }).click();
    flush();
  };
  const openTools = async (name: StudyTool) => {
    (await view.findByTestId('study-tools')).click();
    flush();
    tab(name);
  };
  const closeTools = () => {
    view.getByTestId('study-tools-close').click();
    flush();
  };
  return { ...view, clock, openTools, closeTools, tab };
}

export function controls(
  kv = chessSavedKv({}),
  opened?: Partial<GameStudyProps>
) {
  const view = studyView(kv, undefined, undefined, opened);
  const click = (text: string) => {
    view.getByText(text).click();
    flush();
  };
  const details = async (tool?: StudyTool) => {
    if (tool) return view.openTools(tool);
    (await view.findByTestId('study-lines')).click();
    flush();
  };
  const move = (uci: string) => {
    const board = view.getByTestId('chess-study-board');
    board.getBoundingClientRect = () => new DOMRect(0, 0, 320, 320);
    board.dispatchEvent(new Event('ui-testing:element-layout'));
    flush();
    for (const square of [uci.slice(0, 2), uci.slice(2)]) {
      const target = view.getByRole('button', {
        name: new RegExp('^' + square + ','),
      });
      fireEvent.click(target, { detail: 0 });
      flush();
    }
  };
  const reply = () => {
    expect(view.getByText('Opponent replying…')).toBeTruthy();
    view.clock.advance(480);
    flush();
  };
  return { kv, view, click, details, move, reply };
}
