import {
  type ArrowAppearance,
  activityArrow,
  appearanceColor,
} from '@pkgs/chess-board-root-client-ts/testing/evidence';
import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import { readAnnotations } from './annotation-reads';
import type { BoardWorld } from './board-world';

export type { ArrowAppearance };
export { appearanceColor };
export type FeedbackAppearance = 'usual' | 'centered' | 'gold';
export const chooseActivityArrow = defineAction({
  name: 'chooseActivityArrow',
  act(w: BoardWorld, appearance: ArrowAppearance) {
    w.app.configure({
      arrows: [activityArrow(appearance)],
    });
  },
});
export const supplyFeedbackMarks = defineAction({
  name: 'supplyFeedbackMarks',
  act(w: BoardWorld, appearance: FeedbackAppearance) {
    const marks =
      appearance === 'usual'
        ? {
            e4: { kind: 'check' as const },
            d5: { kind: 'cross' as const },
            f3: { kind: 'doubleExclam' as const },
          }
        : {
            e4: {
              kind: 'check' as const,
              ...(appearance === 'centered'
                ? { corner: 'center' as const }
                : { color: 'gold' }),
            },
          };
    w.app.configure({ cellHighlights: {}, cellFeedback: marks });
  },
});

function describeArrow(
  a: ReturnType<typeof readAnnotations>['arrows'][number]
) {
  return {
    endpoints: a.token.split('@')[1]?.replace('-', ' to ') ?? 'unrecognized',
    color: appearanceColor(a.color),
    line: a.dashed ? 'dashed' : 'solid',
    opacity: a.opacity,
  };
}
export const readArrowAppearances = (w: BoardWorld) =>
  readAnnotations(w).arrows.map(describeArrow);
export const readActivityArrowAppearances = (w: BoardWorld) =>
  readAnnotations(w).activityArrows.map(describeArrow);
export const readArrowAt = (w: BoardWorld, endpoints: string) => {
  const a = readArrowAppearances(w).find(
    (arrow) => arrow.endpoints === endpoints
  );
  return a === undefined
    ? null
    : { ...a, visible: a.opacity > 0 && a.opacity <= 1 };
};
export const readPersonalArrowReport = (w: BoardWorld) => ({
  changes: w.app.userArrowChanges(),
  painted: readArrowAppearances(w),
});
export const appearanceActions = [chooseActivityArrow, supplyFeedbackMarks];
