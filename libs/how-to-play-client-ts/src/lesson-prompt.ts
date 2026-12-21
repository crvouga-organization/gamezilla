import type { LessonStep } from './lesson';

export function namedMistake(
  step: LessonStep,
  wrong: string | null,
  position: string,
  count: number
): string | undefined {
  if (wrong === null) return undefined;
  const specific = step.mistakePrompt?.(wrong, position, count);
  return specific ?? undefined;
}

export function lessonPrompt(
  step: LessonStep,
  position: string,
  count: number,
  challenge: string | undefined
): string {
  if (count === 0 && challenge !== undefined) return challenge;
  return (
    step.nextPrompt?.(position, count, challenge === undefined) ??
    challenge ??
    step.prompt()
  );
}
