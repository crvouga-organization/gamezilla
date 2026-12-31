import { defineAction } from '@platform/test-runtime-shared/define-action';
import {
  MINUTE_MS,
  type FeedbackReportingWorld as World,
} from './report-world';

export const describeBug = defineAction({
  name: 'describeBug',
  pool: false,
  act: (world: World, description: string) => world.alice.describe(description),
});
export const describeBugAtLength = defineAction({
  name: 'describeBugAtLength',
  pool: false,
  act: (world: World, characters: number) =>
    world.alice.describe(
      'The board froze. '.repeat(characters).slice(0, characters)
    ),
});
export const addToDescription = defineAction({
  name: 'addToDescription',
  pool: false,
  act: (world: World) => world.alice.addToDescription(' And once more.'),
});
export const discardDraft = defineAction({
  name: 'discardDraft',
  pool: false,
  act: (world: World) => world.alice.discardDraft(),
});
export const comeBackToDraft = defineAction({
  name: 'comeBackToDraft',
  pool: false,
  act: (world: World, minutes: number) =>
    world.alice.comeBackAfter(minutes * MINUTE_MS),
});
