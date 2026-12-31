import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { ApplicationCondition } from './example-app';
import {
  MINUTE_MS,
  type FeedbackReportingWorld as World,
} from './report-world';

export const applicationCondition = defineAction({
  name: 'applicationCondition',
  pool: false,
  act: (world: World, condition: ApplicationCondition) =>
    world.app.boot(condition),
});
export const reopenApp = defineAction({
  name: 'reopenApp',
  act: (world: World) => world.app.reopen(),
});
export const becomeGuest = defineAction({
  name: 'becomeGuest',
  pool: false,
  act: (world: World) => world.app.setGuest(true),
});
export const signIn = defineAction({
  name: 'signIn',
  pool: false,
  act: (world: World) => world.app.setGuest(false),
});
export const useAnotherDevice = defineAction({
  name: 'useAnotherDevice',
  pool: false,
  act: (world: World) => world.app.useAnotherDevice(),
});
export const openSettings = defineAction({
  name: 'openSettings',
  pool: false,
  act: (world: World) => world.alice.press('example-settings'),
});
export const waitMinutes = defineAction({
  name: 'waitMinutes',
  pool: false,
  act: (world: World, minutes: number) => world.alice.wait(minutes * MINUTE_MS),
});
export const runIntoTrouble = defineAction({
  name: 'runIntoTrouble',
  pool: false,
  act: (world: World) => world.app.runIntoTrouble(),
});
export const typeInApp = defineAction({
  name: 'typeInApp',
  pool: false,
  act: (world: World, text: string) => world.alice.type(text),
});
