import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import type {
  Classroom,
  SkillResult,
} from '@product/how-to-play-client/classroom';
import type { GameLesson } from '@product/how-to-play-client/lesson';
import { ClassroomView } from '@product/how-to-play-client/tour';
import { createSignal, flush } from 'solid-js';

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

function retryReset(view: ReturnType<typeof mountSyllabus>): void {
  const dialog = view.getByRole('dialog', { name: 'Reset Chess progress?' });
  expect(dialog).toHaveTextContent(
    'completed lessons for Chess across your devices'
  );
  expect(dialog).toHaveTextContent('skill check review notes on this device');
  expect(view.getByTestId('practice-reset-cancel')).toBeEnabled();
  const retry = view.getByTestId('practice-reset-confirm');
  expect(retry).toHaveAccessibleName('Reset progress');
  expect(retry).toHaveAttribute('data-intent', 'danger');
  retry.click();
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
    onReset: async () => {
      if (failOnce) {
        failOnce = false;
        throw new Error('network down');
      }
      setCompleted(new Set<string>());
      setReview(undefined);
    },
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
    expect(completed().size).toBe(2);

    queryTestId('practice-reset-progress')?.click();
    flush();
    queryTestId('practice-reset-confirm')?.click();
    await flushMicrotasks();
    expect(document.body.textContent).toContain('Couldn’t reset progress');
    expect(completed().size).toBe(2);
    expect(review()).toBe('assisted');
    retryReset(view);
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
