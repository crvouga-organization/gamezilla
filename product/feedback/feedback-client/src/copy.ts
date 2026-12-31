import { numberFormat } from '@platform/intl-format-client/intl-format';
import {
  MAX_ATTACHMENT_MB,
  MAX_ATTACHMENTS,
} from '@product/feedback-shared/attachments';
import { MAX_DESCRIPTION_LENGTH } from '@product/feedback-shared/bug-report';
import {
  MAX_SCREENSHOT_BYTES,
  MAX_SCREENSHOTS,
} from '@product/feedback-shared/screenshots';

export const MAX_SCREENSHOT_MB = Math.round(
  MAX_SCREENSHOT_BYTES / (1024 * 1024)
);

export type BugReportNotice =
  | 'describe'
  | 'sent'
  | 'offline'
  | 'later'
  | 'limit'
  | 'failed'
  | 'screenshot-refresh-failed'
  | 'too-many'
  | 'too-many-attachments'
  | 'too-large'
  | 'attachment-too-large';

const NOTICE: Record<BugReportNotice, string> = {
  describe: 'Write your feedback before sending.',
  sent: 'Thank you. The team has your feedback.',
  offline: 'Feedback saved on this device. It will send when connected.',
  later: 'Your feedback is kept and will be sent later.',
  limit:
    'You have reached today’s feedback limit. Your feedback is kept and will be sent tomorrow.',
  failed:
    'Your feedback could not be sent. Try again, or remove a screenshot or attachment first.',
  'screenshot-refresh-failed':
    'We couldn’t update the screenshot after the pins changed, so we removed it. Use Snap to take a new one or send without it.',
  'too-many': `Feedback carries at most ${MAX_SCREENSHOTS} screenshots. Remove one to add another.`,
  'too-many-attachments': `Feedback carries at most ${MAX_ATTACHMENTS} attachments. Remove one to add another.`,
  'too-large': `That picture is too large. Pictures can be up to ${MAX_SCREENSHOT_MB} MB. Choose a smaller one.`,
  'attachment-too-large': `That file is too large. A file can be up to ${MAX_ATTACHMENT_MB} MB. Choose a smaller one.`,
};

export function noticeText(notice: BugReportNotice): string {
  return NOTICE[notice];
}

export type BugReportDoneNotice = Extract<
  BugReportNotice,
  'sent' | 'offline' | 'later' | 'limit'
>;

export function doneNotice(
  notice: BugReportNotice | null
): BugReportDoneNotice | null {
  return notice === 'sent' ||
    notice === 'offline' ||
    notice === 'later' ||
    notice === 'limit'
    ? notice
    : null;
}

export function refusalNotice(
  notice: BugReportNotice | null
): BugReportNotice | null {
  return notice === null || notice === 'describe' || doneNotice(notice) !== null
    ? null
    : notice;
}

export function waitingText(count: number): string {
  return count === 1
    ? '1 piece of feedback is waiting to be sent.'
    : `${count} pieces of feedback are waiting to be sent.`;
}

export function descriptionFullText(locale?: string): string {
  return `Your description is full at ${numberFormat(locale).format(MAX_DESCRIPTION_LENGTH)} characters.`;
}

export function screenshotsText(count: number): string {
  return count === 1
    ? 'Your feedback has 1 screenshot.'
    : `Your feedback has ${count} screenshots.`;
}

export function attachmentsText(count: number): string {
  return count === 1
    ? 'Your feedback has 1 attachment.'
    : `Your feedback has ${count} attachments.`;
}

export const FORM = {
  title: 'Send feedback',
  send: 'Send feedback',
  sending: 'Sending…',
  label: 'Your feedback',
  placeholder: 'What happened, or what would make it better?',
} as const;

export const DROP = {
  label: 'Add files',
  hint: 'Tap a screenshot to mark it up, paste from clipboard, or drop files here.',
  over: 'Drop to add to your feedback',
  refused: 'These files cannot be added to your feedback',
  add: 'Add files',
} as const;

export const DISCARD = {
  action: 'Discard draft',
  title: 'Discard this draft?',
  message:
    'Its description, screenshots and attachments are removed from this device for good. The team never gets them.',
  keep: 'Keep draft',
} as const;

export const DEBUG_INFO_NOTE =
  'Includes recent debug info (never what you typed).';
