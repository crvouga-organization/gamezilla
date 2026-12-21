import { expect, mock, spyOn, test } from 'bun:test';
import type {
  Classroom,
  SkillResult,
} from '@libs/how-to-play-client-ts/classroom';
import type { GameLesson } from '@libs/how-to-play-client-ts/lesson';
import { ClassroomView } from '@libs/how-to-play-client-ts/tour';
import {
  applyLessonChange,
  type LessonAttempt,
  type LessonChange,
  startLesson,
} from '@libs/spaces-shared-ts/games';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import type { GameCue, GameCues } from '@pkgs/turn-game-shared-ts/game-cue';
import { SampleAction } from '@pkgs/ui-evidence-client-ts/testing';
import { PracticeSession } from '@pkgs/ui-evidence-client-ts/testing/game';
import {
  type CompanionQuery,
  CompanionVoiceProvider,
} from '@pkgs/ui-semantic-client-ts/semantic-surface';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';

import { createEffect, createSignal, flush } from 'solid-js';

function createBoard(props: {
  readonly position: string;
  readonly readOnly: boolean;
  readonly complete: boolean;
  readonly showGuide: boolean;
  readonly onAction: (action: string) => void;
}) {
  return (
    <PracticeSession
      position={props.position}
      readOnly={props.readOnly}
      guided={props.showGuide}
    >
      <SampleAction testId="mock-move-good" run={() => props.onAction('good')}>
        Good move
      </SampleAction>
      <SampleAction testId="mock-move-bad" run={() => props.onAction('bad')}>
        Bad move
      </SampleAction>
    </PracticeSession>
  );
}

const LESSON: GameLesson = [
  {
    id: 'guided-opening',
    title: () => 'Guided opening',
    objective: () => 'Play the guided first move.',
    explanation: () => 'Control the centre on your opening turn.',
    prompt: () => 'Play the good move.',
    mistakePrompt: (action) =>
      action === 'bad' ? 'Try again. Avoid the bad square.' : null,
    success: () => 'Opening mastered!',
    initial: () => 'start',
    play: (_pos, action) => (action === 'good' ? 'done' : null),
    Board: createBoard,
  },
  {
    id: 'skill-check-tactic',
    title: () => 'Skill check tactic',
    objective: () => 'Find the winning move without a guide.',
    explanation: () =>
      'Tactics combine threats so your opponent cannot stop both.',
    challenge: () => 'Find the winning tactic on your own.',
    prompt: () => 'Hint: play the good move.',
    success: () => 'Tactic solved!',
    initial: () => 'start',
    play: (_pos, action) => (action === 'good' ? 'done' : null),
    Board: createBoard,
  },
];

type SharedClassroomOptions = {
  readonly watching: boolean;
  readonly board: () => LessonAttempt | null;
  readonly onChoose?: (id: string | null) => void;
  readonly onChange?: (change: LessonChange) => void;
  readonly completed?: (id: string) => boolean;
  readonly reviewStatus?: Classroom['reviewStatus'];
  readonly onFinish?: (id: string) => void;
  readonly onReset?: () => Promise<void> | void;
  readonly saveFailed?: () => boolean;
  readonly cues?: GameCues;
  readonly onCue?: (cue: GameCue) => void;
};

function mountSharedClassroom(options: SharedClassroomOptions) {
  const { clock, timers } = createHarnessClock();
  const room: Classroom = {
    board: options.board,
    watching: () => options.watching,
    choose: options.onChoose ?? (() => undefined),
    change: options.onChange ?? (() => undefined),
    completed: options.completed ?? (() => false),
    reviewStatus: options.reviewStatus,
    finish: options.onFinish ?? (() => undefined),
    reset: options.onReset,
    saveFailed: options.saveFailed,
  };
  const requests: CompanionQuery[] = [];
  const [speaking, setSpeaking] = createSignal(false);
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext viewport={{ width: 1280, height: 900 }}>
        <CompanionVoiceProvider
          createDialogue={() => (query) => {
            requests.push(query);
            return { text: query.concept };
          }}
          value={(line) => {
            createEffect(line, (speech) => {
              setSpeaking(speech.enabled);
            });
            return { isLoading: () => false, isSpeaking: speaking };
          }}
        >
          <ClassroomView
            title="Chess"
            lesson={LESSON}
            room={room}
            cues={options.cues}
            onCue={options.onCue}
          />
        </CompanionVoiceProvider>
      </TaskContext>
    </ClockProvider>
  ));
  const advance = (ms: number) => {
    flush();
    clock.advance(ms);
    flush();
  };
  return Object.assign(view, {
    requests,
    advance,
    finish: () => setSpeaking(false),
  });
}

test('completed skill checks update their badge and retry action after an unaided solve', () => {
  const [status, update] = createSignal<SkillResult>('assisted');
  const view = mountSharedClassroom({
    watching: false,
    board: () => null,
    completed: () => true,
    reviewStatus: status,
  });
  try {
    const badge = () => view.getByTestId('practice-lesson-2').textContent;
    expect(view.getByTestId('practice-lesson-1').textContent).toContain(
      'Completed'
    );
    expect(badge()).toContain('Review again');
    expect(view.getByTestId('practice-review')).toBeTruthy();
    update('clean');
    flush();
    expect(badge()).toContain('Solved unaided');
    expect(view.queryByTestId('practice-review')).toBeNull();
  } finally {
    view.unmount();
  }
});

function expectSpectatorSyllabus(
  host: ReturnType<typeof mountSharedClassroom>,
  guest: ReturnType<typeof mountSharedClassroom>
) {
  expect(host.getByTestId('practice-continue')).toBeTruthy();
  expect(host.getByText('0 of 2 lessons complete')).toBeTruthy();

  expect(guest.queryByTestId('practice-continue')).toBeNull();
  expect(guest.getByText('Spectating')).toBeTruthy();
  expect(
    guest.getByText('The host chooses the lesson for everyone in this space.')
  ).toBeTruthy();
  expect(guest.getByTestId('practice-lesson-1').textContent).not.toContain(
    'Completed'
  );
}

test('the companion follows the learner, stays with the visible result and never replays for a spectator', async () => {
  const session = openSharedLesson();
  const { host, guest } = session;
  try {
    await Promise.resolve();
    host.getByTestId('practice-lesson-2').click();
    host.advance(600);
    guest.advance(600);
    expect(host.requests).toEqual([
      { concept: 'lessonStarted', challenge: true },
    ]);
    host.finish();
    host.getByTestId('mock-move-bad').click();
    host.advance(600);
    expect(host.requests.at(-1)).toEqual({
      concept: 'lessonAttempt',
      firstMiss: true,
    });
    host.finish();
    host.getByTestId('practice-hint').click();
    host.advance(600);
    expect(host.requests.at(-1)).toEqual({ concept: 'lessonHint' });
    host.getByTestId('mock-move-good').click();
    host.advance(600);
    expect(host.getByRole('dialog').textContent).toContain('lessonHint');
    host.finish();
    host.advance(600);
    expect(host.requests.at(-1)).toEqual({
      concept: 'lessonCompleted',
      retried: false,
      usedHint: true,
      courseComplete: false,
    });
    expect(host.getByRole('dialog').textContent).toContain('lessonCompleted');
    host.getByTestId('game-result-close').click();
    host.advance(600);
    expect(host.getByTestId('practice-prompt').textContent).toContain(
      'lessonCompleted'
    );
    host.finish();
    host.getByTestId('game-show-result').click();
    host.advance(1000);
    guest.advance(1000);
    expect(host.requests).toHaveLength(4);
    expect(guest.requests).toHaveLength(0);
  } finally {
    host.unmount();
    guest.unmount();
  }
});

function openSharedLesson() {
  const [board, setBoard] = createSignal<LessonAttempt | null>(null);
  const guestChoose = mock((_id: string | null) => undefined);
  const guestChange = mock((_change: LessonChange) => undefined);
  const guestFinish = mock((_id: string) => undefined);
  const hostCompleted = new Set<string>();
  const [completedVersion, setCompletedVersion] = createSignal(0);
  const host = mountSharedClassroom({
    watching: false,
    board,
    onChoose: (id) =>
      setBoard(id === null ? null : startLesson(id, `run-${id}`)),
    onChange: (change) =>
      setBoard((prev) => (prev ? applyLessonChange(prev, change) : null)),
    completed: (id) => {
      completedVersion();
      return hostCompleted.has(id);
    },
    onFinish: (id) => {
      hostCompleted.add(id);
      setCompletedVersion((n) => n + 1);
    },
  });
  const guest = mountSharedClassroom({
    watching: true,
    board,
    onChoose: guestChoose,
    onChange: guestChange,
    completed: () => true,
    onFinish: guestFinish,
  });
  return { host, guest, guestChange, guestFinish, hostCompleted };
}

function expectMirroredSkillCheck(
  session: ReturnType<typeof openSharedLesson>
) {
  session.host.getByTestId('practice-lesson-2').click();
  expect(session.host.getByText('Your turn')).toBeTruthy();
  expect(session.host.getByTestId('practice-hint')).toBeTruthy();
  expect(
    session.host.getByTestId('mock-board').getAttribute('data-guide')
  ).toBe('false');
  expect(session.guest.getByText('Spectating')).toBeTruthy();
  expect(session.guest.getByText('Host’s turn')).toBeTruthy();
  expect(session.guest.getByTestId('practice-prompt').textContent).toContain(
    'Find the winning tactic on your own.'
  );
  expect(session.guest.queryByTestId('practice-hint')).toBeNull();
  expect(session.guest.queryByTestId('practice-retry')).toBeNull();
  expect(session.guest.queryByTestId('practice-syllabus')).toBeNull();
  expect(
    session.guest.getByTestId('mock-board').getAttribute('data-readonly')
  ).toBe('true');
  expect(
    session.guest.getByTestId('mock-board').getAttribute('data-guide')
  ).toBe('false');
}

function expectGuestClicksDoNothing(
  session: ReturnType<typeof openSharedLesson>
) {
  session.guest.getByTestId('mock-move-good').click();
  expect(session.guestChange).not.toHaveBeenCalled();
  expect(session.guestFinish).not.toHaveBeenCalled();
}

function expectSharedHint(session: ReturnType<typeof openSharedLesson>) {
  session.host.getByTestId('practice-hint').click();
  expect(session.guest.getByTestId('practice-prompt').textContent).toContain(
    'Hint: play the good move.'
  );
  expect(
    session.guest.getByTestId('mock-board').getAttribute('data-guide')
  ).toBe('true');
}

function expectSharedCompletion(session: ReturnType<typeof openSharedLesson>) {
  session.host.getByTestId('mock-move-good').click();
  expect(session.host.getByText('Lesson complete')).toBeTruthy();
  expect(session.host.getByTestId('practice-next')).toBeTruthy();
  expect(session.guest.getByText('Lesson complete')).toBeTruthy();
  expect(session.guest.getByTestId('practice-prompt').textContent).toContain(
    'Tactic solved!'
  );
  expect(session.guest.queryByTestId('practice-next')).toBeNull();
  expect(session.guestFinish).not.toHaveBeenCalled();
  expect(session.hostCompleted.has('skill-check-tactic')).toBe(true);
}

test('spectators see read-only syllabus and mirror the host live across moves, hints, mistakes, and completion', () => {
  const session = openSharedLesson();
  try {
    expectSpectatorSyllabus(session.host, session.guest);
    expectMirroredSkillCheck(session);
    expectGuestClicksDoNothing(session);
    expectSharedHint(session);
    expectSharedCompletion(session);
  } finally {
    session.host.unmount();
    session.guest.unmount();
  }
});

function retrySaveButton(): HTMLElement | null {
  return document.body.querySelector<HTMLElement>(
    '[data-testid="practice-retry-save"]'
  );
}

test('host receives contextual mistake feedback and can retry saving progress when persistence fails', () => {
  const [board, setBoard] = createSignal<LessonAttempt | null>(
    startLesson('guided-opening', 'run-1')
  );
  const [saveFailed, setSaveFailed] = createSignal(false);
  const finishes: string[] = [];

  const view = mountSharedClassroom({
    watching: false,
    board,
    onChange: (change) =>
      setBoard((prev) => (prev ? applyLessonChange(prev, change) : null)),
    onFinish: (id) => {
      finishes.push(id);
      setSaveFailed(finishes.length === 1);
    },
    saveFailed,
  });

  try {
    view.getByTestId('mock-move-bad').click();
    expect(view.getByTestId('practice-prompt').textContent).toContain(
      'Avoid the bad square.'
    );

    view.getByTestId('mock-move-good').click();
    expect(finishes).toEqual(['guided-opening']);
    expect(retrySaveButton()).toBeTruthy();

    retrySaveButton()?.click();
    expect(finishes).toEqual(['guided-opening', 'guided-opening']);
    expect(retrySaveButton()).toBeNull();
  } finally {
    view.unmount();
  }
});

function captureFocusCalls() {
  const calls: { element: HTMLElement; options: FocusOptions | undefined }[] =
    [];
  const original = HTMLElement.prototype.focus;
  const spy = spyOn(HTMLElement.prototype, 'focus').mockImplementation(
    function (this: HTMLElement, options?: FocusOptions) {
      calls.push({ element: this, options });
      original.call(this, options);
    }
  );
  return { calls, restore: () => spy.mockRestore() };
}

test('completing a lesson focuses the next-lesson button without scrolling the viewport', () => {
  const [board, setBoard] = createSignal<LessonAttempt | null>(
    startLesson('guided-opening', 'run-1')
  );
  const view = mountSharedClassroom({
    watching: false,
    board,
    onChange: (change) =>
      setBoard((prev) => (prev ? applyLessonChange(prev, change) : null)),
  });
  const focusSpy = captureFocusCalls();

  try {
    view.getByTestId('mock-move-good').click();
    const nextButton = view.getByTestId('practice-next');
    expect(document.activeElement).toBe(nextButton);
    const nextFocus = focusSpy.calls.find(
      (call) => call.element === nextButton
    );
    expect(nextFocus?.options).toEqual({ preventScroll: true });
  } finally {
    focusSpy.restore();
    view.unmount();
  }
});

function expectControlsKeptBehindLessonModal(
  container: HTMLElement
): HTMLElement {
  const controls = container.querySelector<HTMLElement>(
    '[data-game-slot="controls"]'
  );
  expect(controls).not.toBeNull();
  expect(controls).toHaveAttribute('inert');
  expect(controls).toHaveAttribute('aria-hidden', 'true');
  expect(
    controls?.querySelector('[data-testid="practice-next"]')
  ).not.toBeNull();
  expect(
    controls?.querySelector('[data-testid="practice-retry"]')
  ).not.toBeNull();
  if (controls === null) throw new Error('Expected lesson controls bar');
  return controls;
}

test('lessons show concept explanations, play game cues, and celebrate completion in a dismissible modal', () => {
  const [board, setBoard] = createSignal<LessonAttempt | null>(
    startLesson('skill-check-tactic', 'run-1')
  );
  const completed = new Set<string>(['guided-opening']);
  const playedCues: GameCue[] = [];
  const view = mountSharedClassroom({
    watching: false,
    board,
    completed: (id) => completed.has(id),
    onFinish: (id) => completed.add(id),
    onChange: (change) =>
      setBoard((prev) => (prev ? applyLessonChange(prev, change) : null)),
    cues: ({ before, after }) => (before !== after ? ['move'] : []),
    onCue: (cue) => playedCues.push(cue),
  });

  try {
    view.getByTestId('practice-details').click();
    expect(view.getByTestId('practice-explanation').textContent).toContain(
      'Tactics combine threats so your opponent cannot stop both.'
    );

    view.getByTestId('practice-details-close').click();
    view.getByTestId('mock-move-bad').click();
    expect(playedCues).toContain('puzzle-wrong');

    view.getByTestId('practice-hint').click();
    expect(playedCues).toContain('puzzle-hint');

    view.getByTestId('mock-move-good').click();
    expect(playedCues).toContain('move');
    expect(playedCues).toContain('pack-completed');

    expect(view.queryByRole('dialog')).toBeNull();
    view.advance(600);
    const dialog = view.getByRole('dialog');
    expect(dialog.textContent).toContain('Course complete!');
    expect(dialog.textContent).toContain('Tactic solved!');
    expect(view.getByTestId('practice-complete-dialog')).toBeTruthy();
    expect(
      dialog.querySelector('[data-testid="practice-next"]')
    ).not.toBeNull();
    const controls = expectControlsKeptBehindLessonModal(view.container);

    view.getByTestId('game-result-close').click();
    expect(view.queryByRole('dialog')).toBeNull();
    expect(controls).not.toHaveAttribute('inert');
    expect(view.getByTestId('practice-next')).toBeTruthy();
    view.getByTestId('practice-details').click();
    expect(view.getByTestId('practice-explanation').textContent).toContain(
      'Tactic solved!'
    );

    view.getByTestId('practice-details-close').click();
    view.getByTestId('game-show-result').click();
    expect(view.getByRole('dialog')).toBeTruthy();
  } finally {
    view.unmount();
  }
});

test('course settings lets a learner reset completed progress with confirmation and handles reset errors', async () => {
  const [completed, setCompleted] = createSignal(
    new Set(['guided-opening', 'skill-check-tactic'])
  );
  const [review, setReview] = createSignal<SkillResult | undefined>('assisted');
  let failOnce = true;
  const view = mountSharedClassroom({
    watching: false,
    board: () => null,
    completed: (id) => completed().has(id),
    reviewStatus: () => review(),
    onReset: async () => {
      if (failOnce) {
        failOnce = false;
        throw new Error('network down');
      }
      setCompleted(new Set());
      setReview(undefined);
    },
  });
  const body = () => document.body;
  const query = (id: string) =>
    body().querySelector<HTMLElement>(`[data-testid="${id}"]`);

  try {
    expect(view.getByTestId('practice-course-complete')).toBeTruthy();
    view.getByTestId('practice-settings').click();
    flush();
    expect(query('practice-settings-surface')).toBeTruthy();
    expect(query('practice-settings-progress')?.textContent).toContain('2 / 2');

    query('practice-reset-progress')?.click();
    flush();
    query('practice-reset-cancel')?.click();
    flush();
    expect(completed().size).toBe(2);

    query('practice-reset-progress')?.click();
    flush();
    query('practice-reset-confirm')?.click();
    await Promise.resolve();
    await Promise.resolve();
    flush();
    expect(body().textContent).toContain('Couldn’t reset progress');
    expect(completed().size).toBe(2);

    query('practice-reset-confirm')?.click();
    await Promise.resolve();
    await Promise.resolve();
    flush();
    expect(body().textContent).toContain('Course progress reset');
    query('practice-reset-dismiss')?.click();
    flush();

    expect(query('practice-settings-surface')).toBeNull();
    expect(view.queryByTestId('practice-course-complete')).toBeNull();
    expect(view.getByTestId('practice-progress-count').textContent).toContain(
      '0 of 2 lessons complete'
    );
    expect(view.getByTestId('practice-continue').textContent).toContain(
      'Start course'
    );

    view.getByTestId('practice-settings').click();
    flush();
    expect(query('practice-reset-progress')).toHaveAttribute('disabled');
  } finally {
    view.unmount();
  }
});

test('spectators do not see course settings on the syllabus', () => {
  const view = mountSharedClassroom({
    watching: true,
    board: () => null,
    onReset: () => undefined,
  });
  try {
    expect(view.queryByTestId('practice-settings')).toBeNull();
  } finally {
    view.unmount();
  }
});
