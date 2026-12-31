import { afterEach, expect, test } from 'bun:test';
import { installActorHost } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { MAX_SCREENSHOT_BYTES } from '@product/feedback-shared/screenshots';
import {
  captureEvidence,
  copyPicture,
} from '@product/ui-shell-client/evidence';
import { addToDraft } from '../src/draft-files';
import { feedbackMedia, mediaContract } from '../src/feedback-media';
import entry from '../src/feedback-media.actor';
import { BugReportStorage } from '../src/storage';
import { settle } from './support';

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function override(target: object, name: string, value: unknown) {
  const original = Object.getOwnPropertyDescriptor(target, name);
  Reflect.defineProperty(target, name, { configurable: true, value });
  cleanups.push(() => {
    if (original) Reflect.defineProperty(target, name, original);
    else Reflect.deleteProperty(target, name);
  });
}

function host() {
  const transfers: number[] = [];
  const inputs: unknown[] = [];
  const closed: string[] = [];
  cleanups.push(
    installActorHost((name) => {
      expect(name).toBe('feedback-media');
      const [client, worker] = localPorts();
      entry({
        ...worker,
        post(frame, transfer) {
          if (transfer) transfers.push(transfer.length);
          worker.post(frame, transfer);
        },
      });
      return {
        ...client,
        post(frame) {
          if (frame && typeof frame === 'object' && 'data' in frame)
            inputs.push(frame.data);
          client.post(frame);
        },
        close() {
          closed.push(name);
          client.close();
        },
      };
    })
  );
  return { transfers, inputs, closed };
}

const LARGE = 4 * 1024 * 1024;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);

async function draftFile() {
  const storage = new BugReportStorage(
    new ObjectStoreImplInMemory(),
    () => 'draft'
  );
  const draft = await storage.loadDraft();
  const file = new File([new Uint8Array(LARGE - 1), 'x'], 'board.mp4', {
    type: 'video/mp4',
  });
  let reads = 0;
  function add(signal?: AbortSignal) {
    return addToDraft(
      { storage, signal, capturing: false, createId: () => 'first' },
      draft,
      {
        name: file.name,
        contentType: file.type,
        size: file.size,
        blob: async () => file,
        read: async () => {
          reads++;
          return new Uint8Array(await file.arrayBuffer());
        },
      }
    );
  }
  return { storage, draft, add, reads: () => reads };
}

test('large chosen files transfer their bytes without sending file names or detaching the original', async () => {
  const { inputs, transfers, closed } = host();
  expect(await feedbackMedia.read(new Blob(['short']))).toBeNull();
  const { add, storage, draft, reads } = await draftFile();
  expect(await add()).toEqual({ added: 'attachment' });
  expect(reads()).toBe(0);
  expect(inputs).toHaveLength(1);
  const job = inputs[0];
  if (!mediaContract.input(job)) throw new Error('No media job');
  expect(job.source).toBeInstanceOf(Blob);
  expect(job.source).not.toBeInstanceOf(File);
  expect(transfers).toEqual([1]);
  expect(closed).toHaveLength(1);
  const file = draft.attachments[0];
  if (!file) throw new Error('No attachment');
  expect(file.name).toBe('board.mp4');
  expect(file.size).toBe(LARGE);
  expect((await storage.readAttachment(file))?.bytes.at(-1)).toBe(120);
});

test('a failed host reads the original file once and cancellation does not restart work locally', async () => {
  const remove = installActorHost(() => {
    throw new Error('Unavailable');
  });
  const local = await draftFile();
  try {
    expect(await local.add()).toEqual({ added: 'attachment' });
    expect(local.reads()).toBe(1);
  } finally {
    remove();
  }
  const { add, reads, draft } = await draftFile();
  const abort = new AbortController();
  let closed = false;
  cleanups.push(
    installActorHost(() => ({
      listen() {},
      post() {},
      close() {
        closed = true;
      },
    }))
  );
  const job = add(abort.signal);
  await settle();
  abort.abort();
  expect(await job).toEqual({ cancelled: true });
  expect(reads()).toBe(0);
  expect(closed).toBe(true);
  expect(draft.attachments).toEqual([]);
});

function drawing() {
  const paints: unknown[] = [];
  const qualities: (number | undefined)[] = [];
  let released = 0;
  override(globalThis, 'createImageBitmap', async () => ({
    width: 4000,
    height: 3000,
    close: () => {
      released++;
    },
  }));
  override(
    globalThis,
    'OffscreenCanvas',
    class {
      constructor(width: number, height: number) {
        paints.push([width, height]);
      }
      getContext() {
        return {
          fillStyle: '',
          fillRect() {
            paints.push(this.fillStyle);
          },
          drawImage() {
            paints.push('draw');
          },
        };
      }
      async convertToBlob({ type = 'image/png', quality }: ImageEncodeOptions) {
        qualities.push(quality);
        const bytes = quality && quality > 0.56 ? new Uint8Array(30) : JPEG;
        return new Blob([bytes], { type });
      }
    }
  );
  return { qualities, paints, released: () => released };
}

test('the browser normalization port shrinks, flattens and retries JPEG quality within the caller limit', async () => {
  const { transfers } = host();
  const { paints, qualities, released } = drawing();
  document.documentElement.style.setProperty('--ui-color-bg', 'white');
  cleanups.push(() => {
    document.documentElement.style.removeProperty('--ui-color-bg');
  });
  const source = new Blob(['image']);
  const result = await captureEvidence(
    document,
    feedbackMedia
  ).normalizeImage.normalize(
    {
      name: 'image.heic',
      size: source.size,
      contentType: 'image/heic',
      blob: async () => source,
    },
    { maxBytes: JPEG.length }
  );
  expect(result?.bytes).toEqual(JPEG);
  expect(paints).toEqual([[1920, 1440], 'white', 'draw']);
  expect(qualities).toEqual([0.86, 0.72, 0.56]);
  expect(transfers).toEqual([1]);
  expect(released()).toBe(1);
});

test('invalid bounds, unsupported worker imaging and corrupt replies never produce an image', async () => {
  const { inputs } = host();
  override(globalThis, 'OffscreenCanvas', undefined);
  const source = new Blob(['source']);
  expect(
    await feedbackMedia.jpeg(source, '', { maxBytes: MAX_SCREENSHOT_BYTES + 1 })
  ).toBeNull();
  expect(inputs).toHaveLength(0);
  expect(await feedbackMedia.jpeg(source, '', { maxBytes: 128 })).toBeNull();
  expect(inputs).toHaveLength(1);
  expect(mediaContract.output(new Uint8Array([1, 2, 3]).subarray(1))).toBe(
    false
  );
  expect(
    mediaContract.output(new Blob(['wrong'], { type: 'image/jpeg' }))
  ).toBe(false);
});

test('native screenshot bytes transfer without sending the capture plugin or DOM', async () => {
  const { transfers } = host();
  const decoded = await feedbackMedia.decodeNative('/9j/'.repeat(LARGE / 4));
  expect(decoded?.byteLength).toBe((LARGE * 3) / 4);
  expect(decoded?.slice(0, 3)).toEqual(JPEG.slice(0, 3));
  expect(transfers).toEqual([1]);
});

test('clipboard write begins in the gesture while the uncropped PNG is still being prepared', async () => {
  host();
  const { paints, released } = drawing();
  const copied: Blob[] = [];
  let writing = false;
  override(
    window,
    'ClipboardItem',
    function clipboardItem(data: Record<string, Promise<Blob>>) {
      return { data };
    }
  );
  override(window.navigator, 'clipboard', {
    async write(items: { data: { 'image/png': Promise<Blob> } }[]) {
      writing = true;
      for (const item of items) copied.push(await item.data['image/png']);
    },
  });
  const result = copyPicture(
    window,
    Promise.resolve(new Blob(['input'])),
    feedbackMedia
  );
  expect(writing).toBe(true);
  expect(paints).toHaveLength(0);
  expect(await result).toBe(true);
  expect(copied[0]?.type).toBe('image/png');
  expect(paints).toEqual([[4000, 3000], 'draw']);
  expect(released()).toBe(1);
});

test('a browser without worker canvas support retains the DOM JPEG fallback', async () => {
  host();
  override(globalThis, 'OffscreenCanvas', undefined);
  let closed = false;
  override(window, 'createImageBitmap', async () => ({
    width: 2560,
    height: 1440,
    close() {
      closed = true;
    },
  }));
  const sizes: number[][] = [];
  override(window.HTMLCanvasElement.prototype, 'getContext', () => ({
    drawImage(_bitmap: unknown, ...rect: number[]) {
      sizes.push(rect.slice(2));
    },
  }));
  override(
    window.HTMLCanvasElement.prototype,
    'toBlob',
    (resolve: BlobCallback) => {
      resolve(new Blob([JPEG], { type: 'image/jpeg' }));
    }
  );
  const result = await captureEvidence(
    document,
    feedbackMedia
  ).normalizeImage.normalize(
    {
      name: 'picture',
      contentType: 'image/avif',
      size: 3,
      blob: async () => new Blob(['raw']),
    },
    { maxBytes: JPEG.length, maxDimension: 1280 }
  );
  expect(result?.bytes).toEqual(JPEG);
  expect(sizes).toEqual([[1280, 720]]);
  expect(closed).toBe(true);
});
