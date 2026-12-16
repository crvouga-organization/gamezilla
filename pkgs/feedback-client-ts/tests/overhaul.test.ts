import { expect, test } from 'bun:test';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { createDebugBuffer } from '@pkgs/feedback-shared-ts/debug-buffer';
import type {
  ImageNormalizationPort,
  ScreenshotAnnotationMark,
  ScreenshotOptions,
} from '@pkgs/feedback-shared-ts/evidence';
import type {
  BugReportAnnotation,
  BugReportFiles,
  BugReportSubmission,
  ScreenshotFile,
} from '@pkgs/feedback-shared-ts/types';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { BugReportController } from '../src/controller';
import { BugReportStorage } from '../src/storage';
import { PNG } from './support';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const HEIC_BYTES = new Uint8Array([
  0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63,
]);

const PIN_1: BugReportAnnotation = {
  index: 1,
  subject: {
    testIds: ['play-start-btn', 'lobby'],
    component: 'Button',
    screen: 'lobby',
    name: 'Start match',
    role: 'button',
    box: { x: 24, y: 120, width: 160, height: 44 },
    viewport: { width: 390, height: 844 },
    pointer: { x: 104, y: 142 },
    selectedText: null,
  },
  note: 'Button overlaps the bottom tab bar on iPhone',
};

const PIN_2: BugReportAnnotation = {
  index: 2,
  subject: {
    testIds: ['lobby-status'],
    component: 'StatusPill',
    screen: 'lobby',
    name: 'Connecting',
    role: 'status',
    box: { x: 20, y: 64, width: 110, height: 28 },
    viewport: { width: 390, height: 844 },
    pointer: null,
    selectedText: null,
  },
};

function makeController(args?: {
  readonly store?: ObjectStoreImplInMemory;
  readonly normalizeImage?: ImageNormalizationPort;
}) {
  const store = args?.store ?? new ObjectStoreImplInMemory();
  const { clock, timers } = createHarnessClock({ startMs: 1_700_000_000_000 });
  const sent: {
    readonly submission: BugReportSubmission;
    readonly files: BugReportFiles;
  }[] = [];
  const capturedMarks: (readonly ScreenshotAnnotationMark[] | undefined)[] = [];
  let ids = 0;
  const createId = (): string => `id-${++ids}-${clock.now()}`;
  const controller = new BugReportController({
    storage: new BugReportStorage(store, createId),
    send(submission, files) {
      sent.push({ submission, files });
      return Promise.resolve('sent');
    },
    screenshot: {
      capture(options?: ScreenshotOptions): Promise<ScreenshotFile | null> {
        capturedMarks.push(options?.marks);
        return Promise.resolve({ contentType: 'image/png', bytes: PNG });
      },
    },
    ...(args?.normalizeImage ? { normalizeImage: args.normalizeImage } : {}),
    connection: { online: () => true, subscribe: () => () => undefined },
    debug: createDebugBuffer({ clock }),
    providers: () => [],
    clock,
    timers,
    createId,
  });
  return { store, controller, sent, capturedMarks };
}

test('HEIC photo is normalized into an inline JPEG screenshot instead of a binary attachment', async () => {
  const { controller, sent } = makeController({
    normalizeImage: {
      normalize: () =>
        Promise.resolve({ contentType: 'image/jpeg', bytes: JPEG }),
    },
  });
  await controller.ready;
  await controller.open();
  await controller.settled();
  await controller.addFiles([
    {
      name: 'IMG_4210.HEIC',
      contentType: 'image/heic',
      size: HEIC_BYTES.byteLength,
      read: () => Promise.resolve(HEIC_BYTES),
    },
  ]);
  await controller.settled();
  expect(controller.state().screenshots).toHaveLength(2);
  expect(controller.state().attachments).toHaveLength(0);
  controller.describe('iPhone screenshot uploaded cleanly');
  await controller.send();
  expect(sent[0]?.files.pictures).toHaveLength(2);
  expect(sent[0]?.files.pictures[1]?.contentType).toBe('image/jpeg');
  expect(sent[0]?.files.attachments).toHaveLength(0);
  controller.dispose();
});

test('category selection persists across reload and reaches the submitted report', async () => {
  const store = new ObjectStoreImplInMemory();
  const first = makeController({ store });
  await first.controller.ready;
  await first.controller.open();
  first.controller.selectCategory('ui');
  first.controller.describe('Tighten header spacing');
  await first.controller.settled();
  first.controller.dispose();

  const second = makeController({ store });
  await second.controller.ready;
  expect(second.controller.state().category).toBe('ui');
  await second.controller.open();
  await second.controller.send();
  expect(second.sent[0]?.submission.category).toBe('ui');
  second.controller.dispose();
});

test('element pinning captures numbered marks, seeds description from pin notes, and sends annotations', async () => {
  const { controller, sent, capturedMarks } = makeController();
  await controller.ready;
  await controller.open();
  await controller.settled();

  controller.startPicking();
  expect(controller.state().picking).toBe(true);
  controller.commitAnnotations([PIN_1, PIN_2]);
  await controller.settled();

  expect(controller.state().picking).toBe(false);
  expect(controller.state().annotations).toHaveLength(2);
  expect(controller.state().description).toBe(
    'Button overlaps the bottom tab bar on iPhone'
  );
  const lastMarks = capturedMarks[capturedMarks.length - 1];
  expect(lastMarks).toEqual([
    { box: PIN_1.subject.box, label: '1' },
    { box: PIN_2.subject.box, label: '2' },
  ]);

  controller.removeAnnotation(1);
  expect(controller.state().annotations).toHaveLength(1);
  expect(controller.state().annotations[0]?.index).toBe(1);
  expect(controller.state().annotations[0]?.subject.name).toBe('Connecting');

  await controller.send();
  expect(sent[0]?.submission.annotations).toHaveLength(1);
  expect(sent[0]?.submission.subject?.name).toBe('Connecting');
  controller.dispose();
});

test('marking up a screenshot replaces it in place, flags annotated, and sends the updated image', async () => {
  const { controller, sent } = makeController();
  await controller.ready;
  await controller.open();
  await controller.settled();

  const originalId = controller.state().screenshots[0]?.id ?? '';
  expect(originalId).not.toBe('');

  controller.startAnnotating(originalId);
  expect(controller.state().annotatingId).toBe(originalId);
  await controller.saveAnnotatedScreenshot(originalId, {
    contentType: 'image/jpeg',
    bytes: JPEG,
  });
  await controller.settled();

  expect(controller.state().annotatingId).toBeNull();
  expect(controller.state().screenshots).toHaveLength(1);
  expect(controller.state().screenshots[0]?.annotated).toBe(true);

  controller.describe('Marked up the misaligned button');
  await controller.send();
  expect(sent[0]?.files.pictures).toHaveLength(1);
  expect(sent[0]?.files.pictures[0]?.contentType).toBe('image/jpeg');
  expect(sent[0]?.files.pictures[0]?.bytes).toEqual(JPEG);
  controller.dispose();
});

test('capturing another screenshot appends up to 4 and refuses a 5th', async () => {
  const { controller } = makeController();
  await controller.ready;
  await controller.open();
  await controller.settled();

  for (let i = 0; i < 3; i++) {
    controller.captureAnotherScreenshot();
    await controller.settled();
  }
  expect(controller.state().screenshots).toHaveLength(4);
  expect(controller.state().notice).toBeNull();

  controller.captureAnotherScreenshot();
  await controller.settled();
  expect(controller.state().screenshots).toHaveLength(4);
  expect(controller.state().notice).toBe('too-many');
  controller.dispose();
});

test('starting element picker right after sending a report starts a fresh draft cleanly', async () => {
  const { controller, sent } = makeController();
  await controller.ready;
  await controller.open();
  controller.describe('First issue');
  await controller.send();
  expect(sent).toHaveLength(1);
  expect(controller.state().phase).toBe('done');

  controller.close();
  controller.startPicking();
  expect(controller.state().open).toBe(true);
  expect(controller.state().picking).toBe(true);
  expect(controller.state().phase).toBe('draft');

  controller.commitAnnotations([PIN_1]);
  await controller.settled();
  expect(controller.state().annotations).toHaveLength(1);
  expect(controller.state().description).toBe(
    'Button overlaps the bottom tab bar on iPhone'
  );

  await controller.send();
  expect(sent).toHaveLength(2);
  expect(sent[1]?.submission.id).not.toBe(sent[0]?.submission.id);
  expect(sent[1]?.submission.annotations).toHaveLength(1);
  controller.dispose();
});

test('marking up the same screenshot twice replaces bytes cleanly without duplicating', async () => {
  const { controller, sent } = makeController();
  await controller.ready;
  await controller.open();
  await controller.settled();

  const firstId = controller.state().screenshots[0]?.id ?? '';
  controller.startAnnotating(firstId);
  await controller.saveAnnotatedScreenshot(firstId, {
    contentType: 'image/jpeg',
    bytes: JPEG,
  });
  await controller.settled();
  const secondId = controller.state().screenshots[0]?.id ?? '';
  expect(secondId).not.toBe(firstId);

  const editedAgain = new Uint8Array([...JPEG, 0xff, 0xd9]);
  controller.startAnnotating(secondId);
  await controller.saveAnnotatedScreenshot(secondId, {
    contentType: 'image/jpeg',
    bytes: editedAgain,
  });
  await controller.settled();
  expect(controller.state().screenshots).toHaveLength(1);
  expect(controller.state().screenshots[0]?.annotated).toBe(true);

  controller.describe('Edited twice');
  await controller.send();
  expect(sent[0]?.files.pictures).toHaveLength(1);
  expect(sent[0]?.files.pictures[0]?.bytes).toEqual(editedAgain);
  controller.dispose();
});
