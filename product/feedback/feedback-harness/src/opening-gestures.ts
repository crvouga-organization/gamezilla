import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { FeedbackReportingWorld as World } from './report-world';

const SECOND_MS = 1000;
const SHORT_HOLD_MS = 900;

export const useKeyboardAlone = defineAction({
  name: 'useKeyboardAlone',
  pool: false,
  act: (world: World) => world.alice.useKeyboardAlone(),
});
export const listenToApp = defineAction({
  name: 'listenToApp',
  pool: false,
  act: (world: World) => world.app.settle(),
});
export const moveKeyboardThroughBugReport = defineAction({
  name: 'moveKeyboardThroughBugReport',
  pool: false,
  act: (world: World) => world.alice.moveKeyboardThroughBugReport(),
});
export const chooseToReport = defineAction({
  name: 'chooseToReport',
  pool: false,
  act: (world: World) => world.alice.chooseToReport(),
});
export const closeBugReport = defineAction({
  name: 'closeBugReport',
  pool: false,
  act: (world: World) => world.alice.press('bug-report-close'),
});
export const threeFingerPress = defineAction({
  name: 'threeFingerPress',
  pool: false,
  act: (world: World) => world.alice.holdFingers(3, SECOND_MS),
});
export const holdFingersStill = defineAction({
  name: 'holdFingersStill',
  pool: false,
  act: (world: World, fingers: number) =>
    world.alice.holdFingers(fingers, SECOND_MS),
});
export const liftFingersEarly = defineAction({
  name: 'liftFingersEarly',
  pool: false,
  act: (world: World, fingers: number) =>
    world.alice.holdFingers(fingers, SHORT_HOLD_MS),
});
export const reportBugAbout = defineAction({
  name: 'reportBugAbout',
  pool: false,
  act: (world: World, name: string) => world.alice.reportBugAbout(name),
});
