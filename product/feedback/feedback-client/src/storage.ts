import { assert } from '@platform/assert-shared/singleton';
import {
  readBytes,
  readObjectBytes,
  readUtf8,
  writeUtf8,
} from '@platform/object-store-shared/helpers';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import type { AttachmentFile } from '@product/feedback-shared/attachments';
import type { ScreenshotFile } from '@product/feedback-shared/screenshots';
import type {
  BugReportAnnotation,
  BugReportFiles,
  BugReportSubject,
  BugReportSubmission,
  DebugEvent,
  FeedbackCategory,
} from '@product/feedback-shared/types';
import { readMediaBatch } from './media-bytes';
import {
  isBoolean,
  isBugReportAnnotation,
  isBugReportSubmission,
  isDebugEvent,
  isDebugEventList,
  isKeptAttachmentList,
  isStoredCategory,
  optional,
} from './stored-guards';
import {
  type Check,
  hasFields,
  isBugReportSubject,
  isNumber,
  isText,
  listOf,
  orNull,
} from './subject-guard';

export type DraftScreenshot = {
  readonly id: string;
  readonly contentType: string;
  readonly auto: boolean;
  readonly annotated?: boolean;
};

export type DraftAttachment = {
  readonly id: string;
  readonly name: string;
  readonly contentType: string;
  readonly size: number;
};

export type Draft = {
  readonly reportId: string;
  description: string;
  descriptionEdited?: boolean;
  screenshots: DraftScreenshot[];
  attachments: DraftAttachment[];
  screenshotRemoved?: boolean;
  events: readonly DebugEvent[];
  subject?: BugReportSubject;
  category?: FeedbackCategory | null;
  annotations?: BugReportAnnotation[];
};

type StoredDraft = Omit<Draft, 'attachments'> & {
  attachments?: DraftAttachment[];
};

export type KeptBugReport = {
  readonly submission: BugReportSubmission;
  readonly files: BugReportFiles;
};

type KeptAttachmentDescription = Pick<AttachmentFile, 'name' | 'contentType'>;

const JSON_TYPE = 'application/json';
const TURN_DIGITS = 12;
const MAX_TRAIL_WRITES = 64;

const isDraftScreenshot: Check = (value) =>
  hasFields(value, {
    id: isText,
    contentType: isText,
    auto: isBoolean,
    annotated: optional(isBoolean),
  });

const isDraftAttachment: Check = (value) =>
  hasFields(value, {
    id: isText,
    name: isText,
    contentType: isText,
    size: isNumber,
  });

function isStoredDraft(value: unknown): value is StoredDraft {
  return hasFields(value, {
    reportId: isText,
    description: isText,
    descriptionEdited: optional(isBoolean),
    screenshots: listOf(isDraftScreenshot),
    attachments: optional(listOf(isDraftAttachment)),
    screenshotRemoved: optional(isBoolean),
    events: listOf(isDebugEvent),
    subject: optional(isBugReportSubject),
    category: optional(orNull(isStoredCategory)),
    annotations: optional(listOf(isBugReportAnnotation)),
  });
}

export class BugReportStorage {
  private trailSaving: Promise<void> | null = null;
  private trailDirty = false;

  constructor(
    private readonly store: ObjectStore,
    private readonly createId: () => string
  ) {}

  private async readJson<T>(
    key: string,
    isValue: (value: unknown) => value is T
  ): Promise<T | null> {
    try {
      const text = await readUtf8(this.store, key);
      if (text === null) return null;
      const value: unknown = JSON.parse(text);
      return isValue(value) ? value : null;
    } catch {
      return null;
    }
  }

  private writeJson(key: string, value: unknown): Promise<void> {
    return writeUtf8(this.store, key, JSON.stringify(value), JSON_TYPE);
  }

  async reporterId(): Promise<string> {
    const known = await this.readJson('reporter-id.json', isText);
    if (known !== null) return known;
    const id = this.createId();
    await this.writeJson('reporter-id.json', id).catch(() => undefined);
    return id;
  }

  async loadDraft(): Promise<Draft> {
    const draft = await this.readJson('draft.json', isStoredDraft);
    return draft && typeof draft.reportId === 'string'
      ? { ...draft, attachments: draft.attachments ?? [] }
      : {
          reportId: this.createId(),
          description: '',
          screenshots: [],
          attachments: [],
          events: [],
        };
  }

  saveDraft(draft: Draft): Promise<void> {
    return this.writeJson('draft.json', draft).catch(() => undefined);
  }

  async clearDraft(draft: Draft): Promise<Draft> {
    await this.store
      .deleteMany([
        'draft.json',
        ...draft.screenshots.map((screenshot) => `pictures/${screenshot.id}`),
        ...draft.attachments.map((attachment) => `files/${attachment.id}`),
      ])
      .catch(() => undefined);
    return this.loadDraft();
  }

  putPicture(id: string, file: ScreenshotFile): Promise<void> {
    return this.store.put(`pictures/${id}`, file.bytes, file.contentType);
  }

  deletePicture(id: string): Promise<void> {
    return this.store.delete(`pictures/${id}`).catch(() => undefined);
  }

  pictureUrl(id: string): Promise<string | null> {
    return this.store.getUri(`pictures/${id}`).catch(() => null);
  }

  async readPicture(
    screenshot: DraftScreenshot
  ): Promise<ScreenshotFile | null> {
    const bytes = await readObjectBytes(
      this.store,
      `pictures/${screenshot.id}`
    ).catch(() => null);
    return bytes ? { contentType: screenshot.contentType, bytes } : null;
  }

  putAttachment(id: string, bytes: Uint8Array): Promise<void> {
    return this.store.put(`files/${id}`, bytes, 'application/octet-stream');
  }

  deleteAttachment(id: string): Promise<void> {
    return this.store.delete(`files/${id}`).catch(() => undefined);
  }

  async readAttachment(
    attachment: DraftAttachment
  ): Promise<AttachmentFile | null> {
    const bytes = await readObjectBytes(
      this.store,
      `files/${attachment.id}`
    ).catch(() => null);
    return bytes
      ? { name: attachment.name, contentType: attachment.contentType, bytes }
      : null;
  }

  async keep(kept: KeptBugReport): Promise<string> {
    const last = (await this.waitingIds()).at(-1);
    const turn = last === undefined ? 1 : Number.parseInt(last, 10) + 1;
    const folder = `waiting/${String(turn).padStart(TURN_DIGITS, '0')}-${kept.submission.id}`;
    for (const [index, picture] of kept.files.pictures.entries())
      await this.store.put(
        `${folder}/pictures/${index}`,
        picture.bytes,
        picture.contentType
      );
    for (const [index, file] of kept.files.attachments.entries())
      await this.store.put(
        `${folder}/attachments/${index}`,
        file.bytes,
        'application/octet-stream'
      );
    await this.writeJson(
      `${folder}/attachments.json`,
      kept.files.attachments.map(
        ({ name, contentType }): KeptAttachmentDescription => ({
          name,
          contentType,
        })
      )
    );
    await this.writeJson(`${folder}/report.json`, kept.submission);
    return folder.slice('waiting/'.length);
  }

  async waitingIds(): Promise<readonly string[]> {
    const keys = await this.store.listKeys('waiting/').catch(() => []);
    return keys
      .filter((key) => key.endsWith('/report.json'))
      .map((key) => key.split('/')[1] ?? '')
      .sort();
  }

  async readWaiting(id: string): Promise<KeptBugReport | null> {
    const folder = `waiting/${id}`;
    const submission = await this.readJson(
      `${folder}/report.json`,
      isBugReportSubmission
    );
    if (!submission) return null;
    const pictures = await readMediaBatch(
      await this.store.listKeys(`${folder}/pictures/`),
      async (key) => {
        const object = await this.store.get(key);
        return object
          ? {
              contentType: object.contentType,
              bytes: await readBytes(object.body),
            }
          : null;
      }
    );
    return {
      submission,
      files: { pictures, attachments: await this.readKeptAttachments(folder) },
    };
  }

  private async readKeptAttachments(
    folder: string
  ): Promise<readonly AttachmentFile[]> {
    const described =
      (await this.readJson(
        `${folder}/attachments.json`,
        isKeptAttachmentList
      )) ?? [];
    return readMediaBatch(described, async (description, index) => {
      const bytes = await readObjectBytes(
        this.store,
        `${folder}/attachments/${index}`
      ).catch(() => null);
      return bytes ? { ...description, bytes } : null;
    });
  }

  async dropWaiting(id: string): Promise<void> {
    const keys = await this.store.listKeys(`waiting/${id}/`);
    await this.store.deleteMany(keys);
  }

  async loadTrail(): Promise<readonly DebugEvent[]> {
    return (await this.readJson('trail.json', isDebugEventList)) ?? [];
  }

  saveTrail(events: readonly DebugEvent[]): Promise<void> {
    return this.writeJson('trail.json', events).catch(() => undefined);
  }

  keepTrail(snapshot: () => readonly DebugEvent[]): Promise<void> {
    assert.ok(
      typeof snapshot === 'function',
      'keepTrail requires a snapshot function'
    );
    this.trailDirty = true;
    this.trailSaving ??= this.writeTrail(snapshot);
    return this.trailSaving;
  }

  private async writeTrail(
    snapshot: () => readonly DebugEvent[]
  ): Promise<void> {
    assert.ok(
      typeof snapshot === 'function',
      'writeTrail requires a snapshot function'
    );
    for (
      let writes = 0;
      this.trailDirty && writes < MAX_TRAIL_WRITES;
      writes++
    ) {
      this.trailDirty = false;
      await this.saveTrail(snapshot());
    }
    this.trailSaving = null;
  }
}
