import { screen } from './example-person-screen';
import type { FeedbackReportingWorld as World } from './report-world';

export const readKeyboardInBugReport = (_world: World) =>
  screen.keyboardInBugReport();
export const readKeyboardOnDescription = (_world: World) =>
  screen.keyboardOnDescription();
export const readKeyboardPlace = (_world: World) => screen.keyboardPlace();
export const readKeyboardBeforeOpening = (world: World) =>
  world.alice.keyboardBeforeOpening();
export const readKeyboardVisits = (world: World) =>
  world.alice.keyboardVisits();
export const readKeyboardStops = (_world: World) => screen.keyboardStops();
export const readHeardControls = (_world: World) => screen.heardControls();
export const readHeardNotice = (_world: World) => screen.heardNotice();
export const readHeardScreenshots = (_world: World) =>
  screen.heardScreenshots();
