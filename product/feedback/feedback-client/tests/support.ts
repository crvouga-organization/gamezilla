import { eventConstructor } from '@platform/bun-test-solid-client/native-event';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { createDebugBuffer } from '@product/feedback-shared/debug-buffer';
import type {
  CompressedVideo,
  ScreenshotOptions,
  VideoCompressionInput,
  VideoCompressionOptions,
} from '@product/feedback-shared/evidence';
import type { ScreenshotFile } from '@product/feedback-shared/screenshots';
import type {
  BugReportFiles,
  BugReportSubmission,
} from '@product/feedback-shared/types';
import { BugReportController } from '../src/controller';
import type { ChosenFile } from '../src/draft-files';
import type { SendOutcome } from '../src/sender';
import { BugReportStorage } from '../src/storage';

export const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

export function usePageEvents(): () => void {
  const PageEvent = eventConstructor(window);
  class PageErrorEvent extends PageEvent {
    readonly message: string;
    readonly filename: string;
    readonly lineno: number;
    readonly colno: number;
    readonly error: unknown;
    constructor(type: string, init: ErrorEventInit = {}) {
      super(type, init);
      this.message = init.message ?? '';
      this.filename = init.filename ?? '';
      this.lineno = init.lineno ?? 0;
      this.colno = init.colno ?? 0;
      this.error = init.error ?? null;
    }
  }
  const before = {
    Event: globalThis.Event,
    ErrorEvent: globalThis.ErrorEvent,
  };
  Object.assign(globalThis, { Event: PageEvent, ErrorEvent: PageErrorEvent });
  return () => void Object.assign(globalThis, before);
}

export function settle(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

export function chosen(
  bytes: Uint8Array = PNG,
  read: () => Promise<Uint8Array> = () => Promise.resolve(bytes)
): ChosenFile {
  return {
    name: 'board.png',
    contentType: 'image/png',
    size: bytes.byteLength,
    read,
  };
}

const VIDEO = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]);

export function chosenVideo(
  name = 'froze.mp4',
  size = VIDEO.byteLength
): ChosenFile {
  return {
    name,
    contentType: 'video/mp4',
    size,
    read: () => Promise.resolve(VIDEO),
  };
}

function outcome(value: SendOutcome): SendOutcome {
  return value;
}

export type Sent = {
  readonly submission: BugReportSubmission;
  readonly files: BugReportFiles;
};

export function createDevice(store = new ObjectStoreImplInMemory()) {
  const { clock, timers } = createHarnessClock({ startMs: 1_700_000_000_000 });
  const sent: Sent[] = [];
  const highlights: (ScreenshotOptions['highlight'] | null)[] = [];
  const world = {
    store,
    clock,
    timers,
    sent,
    answer: outcome('sent'),
    answerTo: (_submission: BugReportSubmission): SendOutcome | null => null,
    unanswered: false,
    highlights,
    capture: (_options?: ScreenshotOptions): Promise<ScreenshotFile | null> =>
      Promise.resolve({ contentType: 'image/png', bytes: PNG }),
    compressVideo: (
      _file: VideoCompressionInput,
      _options: VideoCompressionOptions
    ): Promise<CompressedVideo | null> => Promise.resolve(null),
  };
  let ids = 0;
  const createId = (): string => `id-${++ids}-${clock.now()}`;
  const controller = new BugReportController({
    storage: new BugReportStorage(store, createId),
    send(submission, files) {
      sent.push({ submission, files });
      if (world.unanswered) return new Promise<SendOutcome>(() => undefined);
      return Promise.resolve(world.answerTo(submission) ?? world.answer);
    },
    screenshot: {
      capture: (options) => {
        world.highlights.push(options?.highlight ?? null);
        return world.capture(options);
      },
    },
    compressVideo: {
      compress: (file, options) => world.compressVideo(file, options),
    },
    connection: { online: () => true, subscribe: () => () => undefined },
    debug: createDebugBuffer({ clock }),
    providers: () => [],
    clock,
    timers,
    createId,
  });
  return Object.assign(world, { controller });
}
