import { expect, test } from 'bun:test';
import type {
  Classroom,
  SkillResult,
} from '@libs/how-to-play-client-ts/classroom';
import type { GameLesson } from '@libs/how-to-play-client-ts/lesson';
import { ClassroomView } from '@libs/how-to-play-client-ts/tour';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { createSignal, flush, untrack } from 'solid-js';

const LESSON: GameLesson = [
  {
    id: 'guided-opening',
    title: () => 'Guided opening',
    objective: () => 'Play the guided first move.',
    prompt: () => 'Play the good move.',
    success: () => 'Opening mastered!',
    initial: () => 'start',
    play: (_pos, action) => (action === 'good' ? 'done' : null),
    Board: () => null,
  },
  {
    id: 'skill-check-tactic',
    title: () => 'Skill check tactic',
    objective: () => 'Find the winning move without a guide.',
    challenge: () => 'Find the winning tactic on your own.',
    prompt: () => 'Hint: play the good move.',
    success: () => 'Tactic solved!',
    initial: () => 'start',
    play: (_pos, action) => (action === 'good' ? 'done' : null),
    Board: () => null,
  },
];

function mountSyllabus(options: {
  readonly watching: boolean;
  readonly completed?: (id: string) => boolean;
  readonly reviewStatus?: Classroom['reviewStatus'];
  readonly onReset?: () => Promise<void> | void;
}) {
  const { clock, timers } = createHarnessClock();
  const room: Classroom = {
    board: () => null,
    watching: () => options.watching,
    choose: () => undefined,
    change: () => undefined,
    completed: options.completed ?? (() => false),
    reviewStatus: options.reviewStatus,
    finish: () => undefined,
    reset: options.onReset,
  };
  return renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext viewport={{ width: 1280, height: 900 }}>
        <ClassroomView title="Chess" lesson={LESSON} room={room} />
      </TaskContext>
    </ClockProvider>
  ));
}

function queryTestId(id: string): HTMLElement | null {
  return document.body.querySelector<HTMLElement>(`[data-testid="${id}"]`);
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  flush();
}

test('course settings lets a learner reset completed progress with confirmation and handles reset errors', async () => {
  const [completed, setCompleted] = createSignal(
    new Set(['guided-opening', 'skill-check-tactic'])
  );
  const [review, setReview] = createSignal<SkillResult | undefined>('assisted');
  let failOnce = true;
  const view = mountSyllabus({
    watching: false,
    completed: (id) => completed().has(id),
    reviewStatus: () => review(),
    onReset: () =>
      new Promise<void>((resolve) => {
        if (failOnce) {
          failOnce = false;
          throw new Error('network down');
        }
        setCompleted(new Set<string>());
        setReview(undefined);

        resolve();
      }),
  });

  try {
    expect(view.getByTestId('practice-course-complete')).toBeTruthy();
    view.getByTestId('practice-settings').click();
    flush();
    expect(queryTestId('practice-settings-surface')).toBeTruthy();
    expect(queryTestId('practice-settings-progress')?.textContent).toContain(
      '2 / 2'
    );

    queryTestId('practice-reset-progress')?.click();
    flush();
    queryTestId('practice-reset-cancel')?.click();
    flush();
    expect(untrack(() => completed().size)).toBe(2);

    queryTestId('practice-reset-progress')?.click();
    flush();
    queryTestId('practice-reset-confirm')?.click();
    await flushMicrotasks();
    expect(document.body.textContent).toContain('Couldn’t reset progress');
    expect(untrack(() => completed().size)).toBe(2);

    queryTestId('practice-reset-confirm')?.click();
    await flushMicrotasks();
    expect(document.body.textContent).toContain('Course progress reset');
    queryTestId('practice-reset-dismiss')?.click();
    flush();

    expect(queryTestId('practice-settings-surface')).toBeNull();
    expect(view.queryByTestId('practice-course-complete')).toBeNull();
    expect(view.getByTestId('practice-progress-count').textContent).toContain(
      '0 of 2 lessons complete'
    );
    expect(view.getByTestId('practice-continue').textContent).toContain(
      'Start course'
    );

    view.getByTestId('practice-settings').click();
    flush();
    expect(queryTestId('practice-reset-progress')).toHaveAttribute('disabled');
  } finally {
    view.unmount();
  }
});

test('spectators do not see course settings on the syllabus', () => {
  const view = mountSyllabus({
    watching: true,
    onReset: () => undefined,
  });
  try {
    expect(view.queryByTestId('practice-settings')).toBeNull();
  } finally {
    view.unmount();
  }
});
