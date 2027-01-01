import type { Attachment, AttachmentFile } from './attachments';
import type { Screenshot, ScreenshotFile } from './screenshots';

export type { Attachment, AttachmentFile, Screenshot, ScreenshotFile };

export type Diagnostic =
  | {
      readonly name: string;
      readonly status: 'available';
      readonly value: unknown;
    }
  | {
      readonly name: string;
      readonly status: 'unavailable';
      readonly reason: string;
    };

export type DiagnosticProvider = {
  readonly name: string;
  collect(signal: AbortSignal): unknown;
};

export type DebugEventKind = 'navigation' | 'choice' | 'trouble' | 'connection';

export type DebugEvent = {
  readonly at: string;
  readonly kind: DebugEventKind;
  readonly text: string;
};

type DebugInfo = {
  readonly events: readonly DebugEvent[];
  readonly details: readonly Diagnostic[];
};

export type BugReportFiles = {
  readonly pictures: readonly ScreenshotFile[];
  readonly attachments: readonly AttachmentFile[];
};

export type ScreenBox = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

export type BugReportSubject = {
  readonly testIds: readonly string[];
  readonly component: string | null;
  readonly screen: string | null;
  readonly name: string | null;
  readonly role: string | null;
  readonly box: ScreenBox;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly pointer: { readonly x: number; readonly y: number } | null;
  readonly selectedText: string | null;
};

export type FeedbackCategory = 'bug' | 'ui' | 'idea' | 'perf';

export type BugReportAnnotation = {
  readonly index: number;
  readonly subject: BugReportSubject;
  readonly note?: string;
};

export type BugReportSubmission = {
  readonly schema: 'bug-report/v1';
  readonly id: string;
  readonly reporterId: string;
  readonly description: string;
  readonly createdAt: string;
  readonly debugInfo: DebugInfo;
  readonly subject?: BugReportSubject;
  readonly category?: FeedbackCategory;
  readonly annotations?: readonly BugReportAnnotation[];
};

export type BugReport = BugReportSubmission & {
  readonly screenshots: readonly Screenshot[];
  readonly attachments: readonly Attachment[];
};

export type CreatedIssue = {
  readonly id: string;
  readonly url?: string;
  readonly location?: string;
};

export type ReceivedBugReport = {
  readonly reporterId: string;
  readonly issue: CreatedIssue;
};

export type DailyBugReports = {
  readonly fromDevice: number;
  readonly total: number;
};

export type BugReportReservation = {
  release(): Promise<void>;
};

export type BugReportRecords = {
  readForSubmission?(): Pick<BugReportRecords, 'find' | 'countOnDay'>;
  reserve?(id: string): Promise<BugReportReservation | null>;
  find(id: string): Promise<ReceivedBugReport | null>;
  countOnDay(day: string, reporterId: string): Promise<DailyBugReports>;
  record(report: BugReport): Promise<CreatedIssue>;
  check(): Promise<void>;
};

type BugReportAttachment = {
  readonly contentType: string;
  readonly body: ReadableStream<Uint8Array>;
  readonly size: number;
};

export type BugReportAttachments = {
  put(
    id: string,
    name: string,
    bytes: Uint8Array,
    contentType: string
  ): Promise<void>;
  get(id: string, name: string): Promise<BugReportAttachment | null>;
  check(): Promise<void>;
};

export type BugReportStore = {
  readonly records: BugReportRecords;
  readonly attachments: BugReportAttachments;
};

export type EditCommand = 'cut' | 'copy' | 'undo' | 'redo' | 'selectAll';

export type BrowserPort = {
  writeText(text: string): Promise<boolean>;
  readText(): Promise<string | null>;
  edit(command: EditCommand): boolean;
  insertText(text: string): boolean;
  copyImage(url: string): Promise<boolean>;
  saveImage(url: string): void;
  openInNewTab(url: string): void;
  search(words: string): void;
  follow(link: Element): void;
  history(): { readonly back: boolean; readonly forward: boolean };
  back(): void;
  forward(): void;
  reload(): void;
  print(): void;
  pageUrl(): string;
};
