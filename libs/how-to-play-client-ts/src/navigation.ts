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

export type LessonFilter = 'all' | 'unfinished';

export function matchingLessonIds(
  lesson: readonly Pick<LessonStep, 'id' | 'title'>[],
  progress: Pick<ClassroomProgress, 'completed'>,
  query: string,
  filter: LessonFilter
): ReadonlySet<string> {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = new Set<string>();
  for (const step of lesson) {
    if (filter === 'unfinished' && progress.completed(step.id)) continue;
    if (terms.length > 0) {
      const title = step.title().toLowerCase();
      if (!terms.every((term) => title.includes(term))) continue;
    }
    matches.add(step.id);
  }
  return matches;
}
