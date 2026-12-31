import {
  attachmentName,
  attachmentType,
  isImageCandidate,
  isVideoAttachment,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS,
  MAX_VIDEO_SOURCE_BYTES,
} from '@product/feedback-shared/attachments';
import { MAX_DESCRIPTION_LENGTH } from '@product/feedback-shared/bug-report';
import type {
  ImageNormalizationPort,
  ScreenshotAnnotationMark,
  VideoCompressionPort,
} from '@product/feedback-shared/evidence';
import type { ScreenshotFile } from '@product/feedback-shared/screenshots';
import {
  MAX_IMAGE_SOURCE_BYTES,
  MAX_SCREENSHOT_BYTES,
  MAX_SCREENSHOTS,
  pictureType,
  SCREENSHOT_TYPE,
} from '@product/feedback-shared/screenshots';
import type { BugReportAnnotation } from '@product/feedback-shared/types';
import type { BugReportNotice } from './copy';
import { readLargeAttachment } from './feedback-media';
import { toBlobPart } from './media-bytes';
import type { BugReportStorage, Draft } from './storage';

export type ChosenFile = {
  readonly name: string;
  readonly contentType: string;
  readonly size: number;
  read(): Promise<Uint8Array>;
  blob?(): Promise<Blob>;
};

type AddEnvironment = {
  readonly storage: BugReportStorage;
  readonly createId: () => string;
  readonly capturing: boolean;
  readonly normalizeImage?: ImageNormalizationPort | undefined;
  readonly compressVideo?: VideoCompressionPort | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly onCompressing?: ((active: boolean) => void) | undefined;
};

type AddOutcome =
  | { readonly refused: BugReportNotice }
  | { readonly added: 'screenshot' | 'attachment' }
  | { readonly cancelled: true };

function fileBlob(file: ChosenFile): () => Promise<Blob> {
  return (
    file.blob ??
    (async () =>
      new Blob([toBlobPart(await file.read())], { type: file.contentType }))
  );
}

async function saveAttachment(
  environment: AddEnvironment,
  draft: Draft,
  file: { readonly name: string; readonly contentType: string },
  bytes: Uint8Array
): Promise<AddOutcome> {
  if (environment.signal?.aborted) return { cancelled: true };
  if (bytes.byteLength > MAX_ATTACHMENT_BYTES)
    return { refused: 'attachment-too-large' };
  if (draft.attachments.length >= MAX_ATTACHMENTS)
    return { refused: 'too-many-attachments' };
  const id = environment.createId();
  await environment.storage.putAttachment(id, bytes);
  draft.attachments.push({
    id,
    name: attachmentName(file.name),
    contentType: attachmentType(file.contentType),
    size: bytes.byteLength,
  });
  await environment.storage.saveDraft(draft);
  return { added: 'attachment' };
}

async function addCompressedVideo(
  environment: AddEnvironment,
  draft: Draft,
  file: ChosenFile
): Promise<AddOutcome> {
  if (draft.attachments.length >= MAX_ATTACHMENTS)
    return { refused: 'too-many-attachments' };
  const compressor = environment.compressVideo;
  if (
    !compressor ||
    !isVideoAttachment(file.contentType, file.name) ||
    file.size > MAX_VIDEO_SOURCE_BYTES
  )
    return { refused: 'attachment-too-large' };

  environment.onCompressing?.(true);
  try {
    const compressed = await compressor.compress(
      {
        name: file.name,
        contentType: file.contentType,
        size: file.size,
        blob: fileBlob(file),
      },
      { maxBytes: MAX_ATTACHMENT_BYTES, signal: environment.signal }
    );
    if (environment.signal?.aborted) return { cancelled: true };
    if (
      !compressed ||
      compressed.bytes.byteLength === 0 ||
      compressed.bytes.byteLength > MAX_ATTACHMENT_BYTES
    )
      return { refused: 'attachment-too-large' };
    return await saveAttachment(
      environment,
      draft,
      compressed,
      compressed.bytes
    );
  } finally {
    environment.onCompressing?.(false);
  }
}

async function saveScreenshot(
  environment: AddEnvironment,
  draft: Draft,
  contentType: string,
  bytes: Uint8Array
): Promise<AddOutcome> {
  if (bytes.byteLength > MAX_SCREENSHOT_BYTES) return { refused: 'too-large' };
  const taken = draft.screenshots.length + (environment.capturing ? 1 : 0);
  if (taken >= MAX_SCREENSHOTS) return { refused: 'too-many' };
  const id = environment.createId();
  await environment.storage.putPicture(id, { contentType, bytes });
  draft.screenshots.push({ id, contentType, auto: false });
  await environment.storage.saveDraft(draft);
  return { added: 'screenshot' };
}

async function tryNormalizedScreenshot(
  environment: AddEnvironment,
  draft: Draft,
  file: ChosenFile
): Promise<AddOutcome | null> {
  const normalizer = environment.normalizeImage;
  if (!normalizer || file.size > MAX_IMAGE_SOURCE_BYTES) return null;
  const taken = draft.screenshots.length + (environment.capturing ? 1 : 0);
  if (taken >= MAX_SCREENSHOTS) return { refused: 'too-many' };
  const normalized = await normalizer
    .normalize(
      {
        name: file.name,
        contentType: file.contentType,
        size: file.size,
        blob: fileBlob(file),
      },
      { maxBytes: MAX_SCREENSHOT_BYTES, signal: environment.signal }
    )
    .catch(() => null);
  if (environment.signal?.aborted) return { cancelled: true };
  if (!normalized) return null;
  const verified = pictureType(normalized.bytes);
  if (verified === null) return null;
  return saveScreenshot(environment, draft, verified, normalized.bytes);
}

async function addDecodedFile(
  environment: AddEnvironment,
  draft: Draft,
  file: ChosenFile,
  bytes: Uint8Array
): Promise<AddOutcome> {
  const contentType = pictureType(bytes);
  if (contentType !== null) {
    if (bytes.byteLength <= MAX_SCREENSHOT_BYTES)
      return saveScreenshot(environment, draft, contentType, bytes);
    const resized = await tryNormalizedScreenshot(environment, draft, file);
    return resized ?? { refused: 'too-large' };
  }
  if (isImageCandidate(file.contentType, file.name)) {
    const converted = await tryNormalizedScreenshot(environment, draft, file);
    if (converted !== null) return converted;
  }
  return saveAttachment(environment, draft, file, bytes);
}

export async function addToDraft(
  environment: AddEnvironment,
  draft: Draft,
  file: ChosenFile
): Promise<AddOutcome> {
  if (environment.signal?.aborted) return { cancelled: true };
  const pictureSized = SCREENSHOT_TYPE.test(file.contentType);
  if (pictureSized && file.size > MAX_SCREENSHOT_BYTES) {
    const resized = await tryNormalizedScreenshot(environment, draft, file);
    return resized ?? { refused: 'too-large' };
  }
  if (!pictureSized && file.size > MAX_ATTACHMENT_BYTES)
    return addCompressedVideo(environment, draft, file);
  const prepared = await readLargeAttachment(file, environment.signal);
  if (environment.signal?.aborted) return { cancelled: true };
  const bytes = prepared ?? (await file.read());
  if (environment.signal?.aborted) return { cancelled: true };
  return addDecodedFile(environment, draft, file, bytes);
}

export function marksForDraft(
  draft: Draft
): readonly ScreenshotAnnotationMark[] | undefined {
  return draft.annotations && draft.annotations.length > 0
    ? draft.annotations.map((pin) => ({
        box: pin.subject.box,
        label: String(pin.index),
      }))
    : undefined;
}

function annotationNotesSummary(
  annotations: readonly BugReportAnnotation[]
): string {
  const noted = annotations
    .map((pin) => ({ index: pin.index, note: pin.note?.trim() ?? '' }))
    .filter((entry) => entry.note !== '');
  const summary =
    noted.length === 1
      ? (noted[0]?.note ?? '')
      : noted.map((entry) => `#${entry.index}: ${entry.note}`).join('\n');
  return summary.slice(0, MAX_DESCRIPTION_LENGTH);
}

function automaticScreenshot(draft: Draft) {
  return draft.screenshots.find((shot) => shot.auto && !shot.annotated);
}

function marksChanged(
  previous: readonly BugReportAnnotation[],
  next: readonly BugReportAnnotation[]
): boolean {
  if (next.length !== previous.length) return true;
  return next.some(({ index, subject }, position) => {
    const old = previous[position];
    if (old?.index !== index) return true;
    const box = old.subject.box;
    return (
      box.x !== subject.box.x ||
      box.y !== subject.box.y ||
      box.width !== subject.box.width ||
      box.height !== subject.box.height
    );
  });
}

export type ScreenshotTarget =
  | { readonly kind: 'initial' | 'snap' }
  | { readonly kind: 'refresh'; readonly id: string };

function changedMarksTarget(
  draft: Draft,
  next: readonly BugReportAnnotation[],
  startingCapture: boolean
): ScreenshotTarget | null {
  if (!marksChanged(draft.annotations ?? [], next)) return null;
  const retained = automaticScreenshot(draft);
  if (retained) return { kind: 'refresh', id: retained.id };
  if (
    !startingCapture ||
    draft.screenshotRemoved ||
    draft.screenshots.some((shot) => shot.annotated)
  )
    return null;
  return { kind: 'initial' };
}

export function applyDraftAnnotations(
  draft: Draft,
  annotations: readonly BugReportAnnotation[],
  startingCapture: boolean
): ScreenshotTarget | null {
  const previous = draft.annotations ?? [];
  if (previous.length === 0 && annotations.length === 0) return null;
  const target = changedMarksTarget(draft, annotations, startingCapture);
  if (
    !draft.descriptionEdited &&
    draft.description === annotationNotesSummary(previous)
  ) {
    draft.description = annotationNotesSummary(annotations);
  }
  draft.annotations = [...annotations];
  if (annotations[0]) draft.subject = annotations[0].subject;
  else delete draft.subject;
  return target;
}

export async function replaceDraftPicture(args: {
  readonly storage: BugReportStorage;
  readonly urls: Map<string, string | null>;
  readonly draft: Draft;
  readonly id: string;
  readonly nextId: string;
  readonly file: ScreenshotFile;
}): Promise<void> {
  const { storage, urls, draft, id, nextId, file } = args;
  await storage.putPicture(nextId, file);
  draft.screenshots = draft.screenshots.map((entry) =>
    entry.id === id
      ? {
          id: nextId,
          contentType: file.contentType,
          auto: false,
          annotated: true,
        }
      : entry
  );
  urls.delete(id);
  await storage.deletePicture(id);
  await storage.saveDraft(draft);
}

async function saveCapture(
  storage: BugReportStorage,
  id: string,
  file: ScreenshotFile | null
): Promise<string | null> {
  if (!file) return null;
  const contentType = pictureType(file.bytes);
  if (contentType === null) return null;
  try {
    await storage.putPicture(id, { contentType, bytes: file.bytes });
    return contentType;
  } catch {
    return null;
  }
}

export async function storeCapturedScreenshot(args: {
  readonly storage: BugReportStorage;
  readonly urls: Map<string, string | null>;
  readonly draft: Draft;
  readonly createId: () => string;
  readonly file: ScreenshotFile | null;
  readonly target: ScreenshotTarget;
}): Promise<{
  readonly screenshots: ReturnType<typeof cachedScreenshotViews>;
  readonly notice?: 'screenshot-refresh-failed';
} | null> {
  const { storage, urls, draft, file, target } = args;
  const refresh = target.kind === 'refresh';
  if (refresh && automaticScreenshot(draft)?.id !== target.id) return null;
  if (!refresh && draft.screenshots.length >= MAX_SCREENSHOTS) return null;
  const id = refresh ? target.id : args.createId();
  const contentType = await saveCapture(storage, id, file);
  if (contentType === null) {
    if (!refresh || automaticScreenshot(draft)?.id !== id) return null;
    clearDraftMedia(draft, 'screenshot', id);
    urls.delete(id);
    await storage.deletePicture(id);
    await storage.saveDraft(draft);
    return {
      screenshots: cachedScreenshotViews(draft, urls),
      notice: 'screenshot-refresh-failed',
    };
  }
  const captured = { id, contentType, auto: target.kind !== 'snap' };
  urls.delete(id);
  draft.screenshots = refresh
    ? draft.screenshots.map((shot) => (shot.id === id ? captured : shot))
    : [captured, ...draft.screenshots];
  await storage.saveDraft(draft);
  return { screenshots: await loadScreenshotViews(draft, urls, storage) };
}

export function draftAttachmentViews(draft: Draft | null): readonly {
  readonly id: string;
  readonly name: string;
  readonly size: number;
}[] {
  return (draft?.attachments ?? []).map(({ id, name, size }) => ({
    id,
    name,
    size,
  }));
}

export function cachedScreenshotViews(
  draft: Draft | null,
  urls: ReadonlyMap<string, string | null>
): readonly {
  readonly id: string;
  readonly url: string | null;
  readonly annotated?: boolean;
}[] {
  return (draft?.screenshots ?? []).map(({ id, annotated }) => ({
    id,
    url: urls.get(id) ?? null,
    ...(annotated ? { annotated } : {}),
  }));
}

export async function loadScreenshotViews(
  draft: Draft | null,
  urls: Map<string, string | null>,
  storage: BugReportStorage
): Promise<
  readonly {
    readonly id: string;
    readonly url: string | null;
    readonly annotated?: boolean;
  }[]
> {
  for (const { id } of draft?.screenshots ?? []) {
    if (!urls.has(id)) urls.set(id, await storage.pictureUrl(id));
  }
  return cachedScreenshotViews(draft, urls);
}

export function clearDraftMedia(
  draft: Draft,
  kind: 'screenshot' | 'attachment',
  id: string
): void {
  if (kind === 'screenshot') {
    draft.screenshots = draft.screenshots.filter((entry) => entry.id !== id);
    draft.screenshotRemoved = true;
    return;
  }
  draft.attachments = draft.attachments.filter((entry) => entry.id !== id);
}
