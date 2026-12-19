import type { ClassroomProgress } from './classroom';
import type { LessonStep } from './lesson';

export function nextIncompleteStep<T extends Pick<LessonStep, 'id'>>(
  lesson: readonly T[],
  progress: Pick<ClassroomProgress, 'completed'>,
  current = -1
): T | undefined {
  const start = current + 1;
  const otherSteps = current < 0 ? lesson.length : lesson.length - 1;
  for (let offset = 0; offset < otherSteps; offset++) {
    const step = lesson[(start + offset) % lesson.length];
    if (step && !progress.completed(step.id)) return step;
  }
  return undefined;
}
