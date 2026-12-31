import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { ExampleFile } from './example-person';
import type { FeedbackReportingWorld as World } from './report-world';

export const deviceTakesNoScreenshot = defineAction({
  name: 'deviceTakesNoScreenshot',
  pool: false,
  act: (world: World) => world.app.phone.setTakesScreenshots(false),
});
export const deviceCompressesNoVideos = defineAction({
  name: 'deviceCompressesNoVideos',
  pool: false,
  act: (world: World) => world.app.phone.setCompressesVideos(false),
});
export const removeScreenshot = defineAction({
  name: 'removeScreenshot',
  pool: false,
  act: (world: World) => world.alice.press('bug-report-remove-screenshot'),
});
export const addFiles = defineAction({
  name: 'addFiles',
  pool: false,
  act: (world: World, files: readonly ExampleFile[]) =>
    world.alice.addFiles(files),
});
export const dropFiles = defineAction({
  name: 'dropFiles',
  pool: false,
  act: (world: World, files: readonly ExampleFile[]) =>
    world.alice.dropFiles(files),
});
export const dragFilesOver = defineAction({
  name: 'dragFilesOver',
  pool: false,
  act: (world: World, file: ExampleFile) => world.alice.dragFilesOver(file),
});
export const dragFilesAway = defineAction({
  name: 'dragFilesAway',
  pool: false,
  act: (world: World, file: ExampleFile) => world.alice.dragFilesAway(file),
});
export const removeAttachment = defineAction({
  name: 'removeAttachment',
  pool: false,
  act: (world: World) => world.alice.press('bug-report-remove-attachment'),
});
export const haveAttachments = defineAction({
  name: 'haveAttachments',
  pool: false,
  act: (world: World, count: number) => world.alice.haveAttachments(count),
});
export const haveScreenshots = defineAction({
  name: 'haveScreenshots',
  pool: false,
  act: (world: World, count: number) => world.alice.haveScreenshots(count),
});
