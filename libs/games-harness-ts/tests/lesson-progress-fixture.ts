import type {
  ClassroomProgress,
  SkillResult,
} from '@libs/how-to-play-client-ts/classroom';
import { createSignal } from 'solid-js';

export function memoryProgress(initial: readonly string[] = []): {
  readonly progress: ClassroomProgress;
  readonly saved: Set<string>;
} {
  const saved = new Set<string>(initial);
  const recent = new Map<string, SkillResult>();
  const [version, setVersion] = createSignal(0);
  return {
    saved,
    progress: {
      reviewStatus: (id) => {
        version();
        return recent.get(id);
      },
      recordReview: (id, status) => {
        recent.set(id, status);
        setVersion((n) => n + 1);
      },
      completed: (id) => {
        version();
        return saved.has(id);
      },
      finish: (id) => {
        saved.add(id);
        setVersion((n) => n + 1);
      },
      reset: () => {
        saved.clear();
        recent.clear();
        setVersion((n) => n + 1);
      },
    },
  };
}
